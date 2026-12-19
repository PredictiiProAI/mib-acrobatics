import { markOrderPaid } from "@/lib/shop.server";
import { verifyWebhook } from "@/lib/stripe.server";

export async function POST(request: Request) {
  const payload = await request.text();
  const event = verifyWebhook(payload, request.headers.get("stripe-signature"));
  if (!event) return new Response("invalid signature", { status: 400 });
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const session = event.data.object;
    if (session.payment_status === "paid" && session.client_reference_id) {
      await markOrderPaid(session.client_reference_id, session.id);
    }
  }
  return Response.json({ received: true });
}
