/** Meta Pixel events. Nothing happens unless <Pixel> has started it. */

type Fbq = {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  loaded: boolean;
  version: string;
  push: Fbq;
  disablePushState: boolean;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

// Events raised before the pixel starts, such as the first product view.
let waiting: [string, object][] = [];

/** Links to orders and password resets hold secret tokens, so Meta never hears about those pages. */
export const isPrivate = (path: string) => /^\/(order|reset-password|forgot-password|account|admin)(\/|$)/.test(path);

export function track(event: string, data: object = {}) {
  if (isPrivate(window.location.pathname)) return;
  if (window.fbq) window.fbq("track", event, data);
  else waiting = [...waiting, [event, data] as [string, object]].slice(-5);
}

export function startPixel(id: string) {
  if (window.fbq) return;
  const fbq = ((...args: unknown[]) => {
    if (fbq.callMethod) fbq.callMethod(...args);
    else fbq.queue.push(args);
  }) as Fbq;
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = "2.0";
  fbq.queue = [];
  fbq.disablePushState = true;
  window.fbq = window._fbq = fbq;
  // Without this, Meta also reads button clicks and form details by itself.
  fbq("set", "autoConfig", false, id);
  fbq("init", id);
  const script = document.createElement("script");
  script.async = true;
  script.src = "https://connect.facebook.net/en_US/fbevents.js";
  document.head.append(script);
}

export function flushPixel() {
  const events = waiting;
  waiting = [];
  for (const [event, data] of events) track(event, data);
}
