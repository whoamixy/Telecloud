import App from "@/components/App";

// Always render fresh HTML. The prerendered shell used to ship
// `Cache-Control: s-maxage=31536000`; any shared cache that honoured it would
// keep serving a stale shell (with expired /_next chunk hashes) after a deploy —
// which shows up as a broken/blank Mini App inside Telegram's WebView.
export const dynamic = "force-dynamic";

export default function Page() {
  return <App />;
}
