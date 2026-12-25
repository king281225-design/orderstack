import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTenantBySlug } from "@/lib/data/tenants";
import { getOrderForTenant } from "@/lib/data/orders";
import { getCustomerLoyaltySnapshot } from "@/lib/data/customers";
import { buildUpiQr } from "@/lib/upi";
import { formatINR } from "@/lib/money";
import { getRazorpayKeyId } from "@/lib/payments/razorpay";
import { OrderStatusView } from "@/components/storefront/order-status-view";
import { RazorpayPayNowButton } from "@/components/storefront/razorpay-pay-now-button";
import { tenantSeason } from "@/lib/plans";

// Order-specific data, not content — never indexed.
export const metadata: Metadata = { robots: { index: false, follow: false } };

const PAYMENT_METHOD_LABEL = {
  UPI: "UPI",
  COD: "Cash on delivery",
  // CARD is a dashboard/counter-only payment method (see New Bill) — a
  // customer only ever sees this if they open a manually-created order's
  // status link, which storefront checkout itself never produces.
  CARD: "Card",
  RAZORPAY: "Paid online",
  // A customer never reaches this page for an aggregator order in practice
  // (Zomato/Swiggy/Magicpin orders are tracked on the platform's own app,
  // not this storefront) — included only so the lookup below is exhaustive.
  AGGREGATOR: "Paid via delivery app",
} as const;

export const dynamic = "force-dynamic";

export default async function OrderStatusPage({
  params,
}: {
  params: Promise<{ slug: string; orderId: string }>;
}) {
  const { slug, orderId } = await params;
  const tenant = await getTenantBySlug(slug);
  if (!tenant || tenant.status === "SUSPENDED") notFound();

  const order = await getOrderForTenant(tenant.id, orderId);
  if (!order) notFound();

  // Shown as a small "here's where you stand" note below the order —
  // reflects the balance AFTER this order's own redemption/earning already
  // landed (see createOrder), not a stale pre-order snapshot.
  const loyalty = await getCustomerLoyaltySnapshot(tenant.id, order.customerPhone);

  // Same rule as the manual-bill printed invoice (invoice-view.tsx): a
  // customer is always in the same state as the restaurant they're
  // ordering from, so a configured state means CGST+SGST, never IGST — just
  // the compliant way to present the same tax amount that already exists
  // whenever gstRatePercent is set.
  const showGstSplit = order.taxCents > 0 && Boolean(tenant.businessState) && order.gstRatePercent != null;
  const halfGstRate = showGstSplit ? order.gstRatePercent! / 2 : 0;
  const sgstCents = showGstSplit ? Math.floor(order.taxCents / 2) : 0;
  const cgstCents = showGstSplit ? order.taxCents - sgstCents : 0;

  const showQr = order.paymentMethod === "UPI" && Boolean(tenant.upiId) && order.status !== "CANCELLED";
  const qr = showQr
    ? await buildUpiQr({
        upiId: tenant.upiId!,
        payeeName: tenant.upiPayeeName || tenant.name,
        amountCents: order.totalCents,
        note: `Order #${order.orderNumber}`,
        reference: `ORD${order.orderNumber}`,
      })
    : null;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6 px-4 py-6">
      <div>
        {tenantSeason(tenant) && (
          <p className="xmas-heading mb-1 text-sm font-bold">
              {tenantSeason(tenant) === "christmas" ? "🎄 Thank you & Merry Christmas!" : "🎉 Thank you & Happy New Year!"}
            </p>
        )}
        <h1 className="text-lg font-semibold text-gray-900">Order #{order.orderNumber}</h1>
        <p className="text-sm text-gray-500">Thanks, {order.customerName} — we&apos;ll keep this updated.</p>
      </div>

      <section className="rounded-lg border border-gray-200 bg-white p-4">
        <OrderStatusView slug={slug} orderId={order.id} initialStatus={order.status} />
      </section>

      {qr && (
        <section className="flex flex-col items-center gap-2 rounded-lg border border-gray-200 bg-white p-4 text-center">
          <p className="text-sm font-medium text-gray-900">Pay via UPI</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr.qrDataUrl} alt="UPI payment QR code" className="h-56 w-56" />
          <p className="text-sm text-gray-600">{formatINR(order.totalCents)} to {tenant.upiId}</p>
          <p className="text-xs text-gray-400">Scan with any UPI app, or pay cash if you&apos;d rather.</p>
        </section>
      )}

      {order.paymentMethod === "RAZORPAY" &&
        order.paymentStatus === "PENDING" &&
        order.razorpayOrderId &&
        order.status !== "CANCELLED" && (
          <section className="flex flex-col items-center gap-2 rounded-lg border border-gray-200 bg-white p-4 text-center">
            <p className="text-sm font-medium text-gray-900">Payment not completed</p>
            <p className="text-xs text-gray-500">
              Looks like the payment window was closed before finishing. You can try again below.
            </p>
            <RazorpayPayNowButton
              slug={slug}
              orderId={order.id}
              razorpayOrderId={order.razorpayOrderId}
              keyId={getRazorpayKeyId() ?? ""}
              amountCents={order.totalCents}
              restaurantName={tenant.name}
              customerName={order.customerName}
              customerPhone={order.customerPhone}
            />
          </section>
        )}

      <section className="rounded-lg border border-gray-200 bg-white p-4">
        <h2 className="mb-2 text-sm font-semibold text-gray-900">Order details</h2>
        <ul className="flex flex-col divide-y divide-gray-100 text-sm">
          {order.items.map((line) => (
            <li key={line.id} className="flex justify-between py-1.5">
              <span>
                {line.quantity} × {line.nameSnapshot}
              </span>
              <span>{formatINR(line.priceCentsSnapshot * line.quantity)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-2 border-t border-gray-100 pt-2 text-sm">
          {(order.discountCents > 0 || order.taxCents > 0) && (
            <div className="flex justify-between text-gray-500">
              <span>Subtotal</span>
              <span>{formatINR(order.subtotalCents)}</span>
            </div>
          )}
          {order.discountCents > 0 && (
            <div className="flex justify-between text-green-700">
              <span>Coupon {order.couponCode}</span>
              <span>−{formatINR(order.discountCents)}</span>
            </div>
          )}
          {order.loyaltyDiscountCents > 0 && (
            <div className="flex justify-between text-amber-700">
              <span>Loyalty points ({order.loyaltyPointsRedeemed})</span>
              <span>−{formatINR(order.loyaltyDiscountCents)}</span>
            </div>
          )}
          {order.taxCents > 0 && !showGstSplit && (
            <div className="flex justify-between text-gray-500">
              <span>Tax / GST</span>
              <span>+ {formatINR(order.taxCents)}</span>
            </div>
          )}
          {showGstSplit && (
            <>
              <div className="flex justify-between text-gray-500">
                <span>CGST @ {halfGstRate}%</span>
                <span>+ {formatINR(cgstCents)}</span>
              </div>
              <div className="flex justify-between text-gray-500">
                <span>SGST @ {halfGstRate}%</span>
                <span>+ {formatINR(sgstCents)}</span>
              </div>
            </>
          )}
          <div className="flex justify-between font-semibold">
            <span>Total</span>
            <span>{formatINR(order.totalCents)}</span>
          </div>
        </div>
        <p className="mt-2 text-xs text-gray-500">
          {order.fulfillmentType === "DELIVERY"
            ? `Delivery to ${order.deliveryAddress}`
            : order.fulfillmentType === "DINE_IN"
              ? `Table ${order.tableLabel}`
              : "Takeaway"}{" "}
          · {PAYMENT_METHOD_LABEL[order.paymentMethod]}
          {order.paymentMethod === "RAZORPAY" &&
            ` (${order.paymentStatus === "PAID" ? "paid" : order.paymentStatus === "FAILED" ? "failed" : "pending"})`}
        </p>
      </section>

      {loyalty && (
        <p className="text-center text-xs text-gray-500">
          You have <strong>{loyalty.pointsBalance} loyalty points</strong> with {tenant.name} (worth{" "}
          {formatINR(loyalty.pointsBalance * loyalty.rupeesPerPoint * 100)}) — use them on your next order.
        </p>
      )}
    </div>
  );
}
