"use client";

import dynamic from "next/dynamic";

// pdf.js and canvas rendering only work in the browser, so we disable SSR for the editor.
const Editor = dynamic(() => import("@/components/Editor"), { ssr: false });

export default function Home() {
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <Editor />
    </div>
  );
}
