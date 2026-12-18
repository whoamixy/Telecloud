import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        // Mini Apps must be openable as top-level documents AND as iframes
        // (web.telegram.org opens them framed). Nothing may set X-Frame-Options;
        // this header makes the permissive intent explicit and durable.
        source: "/:path*",
        headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }],
      },
    ];
  },
};

export default nextConfig;
