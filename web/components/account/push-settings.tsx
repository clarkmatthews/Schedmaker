"use client";

import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import {
  removePushSubscriptionAction,
  savePushSubscriptionAction,
  sendTestPushAction,
} from "@/lib/actions/push";

function keyBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(padded);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

async function registration() {
  return navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
}

type Support = "checking" | "unsupported" | "ios-install" | "supported";

function detectSupport(): Support {
  const capable = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (capable) return "supported";
  // iPhones only allow notifications for apps added to the home screen.
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia("(display-mode: standalone)").matches;
  return ios && !standalone ? "ios-install" : "unsupported";
}

/** Phone and browser notifications for this device. */
export function PushSettings({ publicKey }: { publicKey: string | null }) {
  const [support, setSupport] = useState<Support>("checking");
  const [subscribed, setSubscribed] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, start] = useTransition();

  useEffect(() => {
    const found = detectSupport();
    let cancelled = false;
    (async () => {
      let current = false;
      if (found === "supported") {
        const existing = await navigator.serviceWorker.getRegistration("/");
        current = Boolean(await existing?.pushManager.getSubscription());
      }
      if (cancelled) return;
      setSupport(found);
      setSubscribed(current);
      setBlocked(found === "supported" && Notification.permission === "denied");
    })().catch(() => {
      if (!cancelled) setSupport(found);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function turnOn() {
    if (!publicKey) return;
    setError(null);
    setNotice(null);
    start(async () => {
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setBlocked(permission === "denied");
          setError("Notifications weren't allowed. You can allow them in your browser's site settings.");
          return;
        }
        const reg = await registration();
        await navigator.serviceWorker.ready;
        const subscription =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
        const result = await savePushSubscriptionAction(subscription.toJSON(), navigator.userAgent);
        if (result.error) {
          setError(result.error);
          return;
        }
        setSubscribed(true);
        setNotice("Notifications are on for this device.");
      } catch {
        setError("This browser couldn't turn on notifications.");
      }
    });
  }

  function turnOff() {
    setError(null);
    setNotice(null);
    start(async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const subscription = await reg?.pushManager.getSubscription();
        if (subscription) {
          await removePushSubscriptionAction(subscription.endpoint);
          await subscription.unsubscribe();
        }
        setSubscribed(false);
        setNotice("Notifications are off for this device.");
      } catch {
        setError("Couldn't turn notifications off. Try again.");
      }
    });
  }

  function test() {
    setError(null);
    setNotice(null);
    start(async () => {
      const result = await sendTestPushAction();
      if (result.error) setError(result.error);
      else setNotice("Test sent. It should show up in a few seconds.");
    });
  }

  return (
    <section className="space-y-2 rounded-lg border border-border bg-white p-5">
      <h2 className="text-lg font-semibold">Phone notifications</h2>
      <p className="text-sm text-muted">
        Get a notification on this device when a schedule is published, a shift swap is decided, a shift is up
        for grabs, or time off is approved. Turn it on separately on each phone or computer.
      </p>
      {!publicKey ? (
        <p className="text-sm text-muted">Notifications aren&rsquo;t set up on this server yet.</p>
      ) : support === "checking" ? null : support === "ios-install" ? (
        <p className="text-sm text-ink">
          On iPhone, first add Schedmaker to your home screen: tap Share, then <b>Add to Home Screen</b>. Open it
          from there and come back to this page.
        </p>
      ) : support === "unsupported" ? (
        <p className="text-sm text-muted">This browser can&rsquo;t show notifications.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {subscribed ? (
            <>
              <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">On</span>
              <Button type="button" variant="outline" disabled={busy} onClick={test}>
                Send a test
              </Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={turnOff}>
                Turn off
              </Button>
            </>
          ) : (
            <Button type="button" variant="outline" disabled={busy || blocked} onClick={turnOn}>
              Turn on notifications
            </Button>
          )}
        </div>
      )}
      {blocked && !subscribed ? (
        <p className="text-sm text-muted">
          This browser is blocking notifications from Schedmaker. Allow them in the site settings, then reload.
        </p>
      ) : null}
      <FieldError message={error} />
      {notice ? <p className="text-sm text-teal-dark">{notice}</p> : null}
    </section>
  );
}
