import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.116.0";
import webpush from "npm:web-push@3.6.7";

const response = (body: unknown, status = 200) => Response.json(body, { status });

Deno.serve(async (request) => {
  if (request.method !== "POST") return response({ error: "method_not_allowed" }, 405);

  const { notification_id: notificationId } = await request.json().catch(() => ({}));
  if (!notificationId || typeof notificationId !== "string") return response({ error: "notification_id_required" }, 400);

  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || (secretKeys ? JSON.parse(secretKeys).default : null);
  const url = Deno.env.get("SUPABASE_URL");
  if (!serviceKey || !url) return response({ error: "server_configuration_missing" }, 500);

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: config, error: configError } = await supabase.from("push_config")
    .select("vapid_public_key,vapid_private_key,subject,dispatch_secret")
    .eq("singleton", true)
    .single();
  if (configError || !config) return response({ error: "server_configuration_missing" }, 500);
  if (request.headers.get("x-push-dispatch-secret") !== config.dispatch_secret) return response({ error: "forbidden" }, 403);
  const { data: notification, error: notificationError } = await supabase.from("student_notifications")
    .select("id,student_id,item_id,message,created_at")
    .eq("id", notificationId)
    .single();
  if (notificationError || !notification) return response({ error: "push_record_not_found" }, 404);

  webpush.setVapidDetails(config.subject, config.vapid_public_key, config.vapid_private_key);
  const { data: subscriptions, error: subscriptionError } = await supabase
    .from("push_subscriptions")
    .select("id,endpoint,p256dh,auth")
    .eq("student_id", notification.student_id);
  if (subscriptionError) return response({ error: subscriptionError.message }, 500);

  let delivered = 0;
  for (const subscription of subscriptions || []) {
    const { data: existing } = await supabase.from("push_deliveries")
      .select("delivered_at,attempt_count")
      .eq("notification_id", notification.id)
      .eq("subscription_id", subscription.id)
      .maybeSingle();
    if (existing?.delivered_at) continue;

    try {
      await webpush.sendNotification(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        JSON.stringify({
          title: "운정 Lost & Found",
          body: notification.message,
          icon: "/icon-192.svg",
          badge: "/icon-192.svg",
          tag: `notification-${notification.id}`,
          data: { notificationId: notification.id, itemId: notification.item_id, url: "/?notification=" + notification.id },
        }),
        { TTL: 60 * 60 * 24 }
      );
      delivered += 1;
      await supabase.from("push_deliveries").upsert({
        notification_id: notification.id,
        subscription_id: subscription.id,
        delivered_at: new Date().toISOString(),
        last_error: null,
        attempt_count: (existing?.attempt_count || 0) + 1,
      });
    } catch (error) {
      const statusCode = Number(error?.statusCode || 0);
      if (statusCode === 404 || statusCode === 410) {
        await supabase.from("push_subscriptions").delete().eq("id", subscription.id);
      } else {
        await supabase.from("push_deliveries").upsert({
          notification_id: notification.id,
          subscription_id: subscription.id,
          last_error: String(error?.message || "push_failed").slice(0, 500),
          attempt_count: (existing?.attempt_count || 0) + 1,
        });
      }
    }
  }

  return response({ ok: true, delivered });
});
