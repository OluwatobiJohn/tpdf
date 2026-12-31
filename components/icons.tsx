import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function make(paths: React.ReactNode, displayName: string) {
  const Icon = ({ size = 18, strokeWidth = 1.8, ...rest }: IconProps) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {paths}
    </svg>
  );
  Icon.displayName = displayName;
  return Icon;
}

export const IconCursor = make(<path d="M5 3l14 7.5-6.2 1.7L10 19 5 3z" />, "IconCursor");
export const IconText = make(<><path d="M5 6V4.5h14V6" /><path d="M12 4.5V20" /><path d="M9 20h6" /></>, "IconText");
export const IconEditText = make(
  <><path d="M4 7V5h10v2" /><path d="M9 5v13" /><path d="M7 18h4" /><path d="M14.5 19.5l1-3.5 5-5a1.4 1.4 0 0 1 2 2l-5 5-3.5 1z" /></>,
  "IconEditText"
);
export const IconSignature = make(
  <><path d="M3 17c3-1 4.5-9 7-9 2.2 0-1.8 9 1 9 1.6 0 2.4-3 4-3 1.2 0 1.2 2 2.4 2 .9 0 1.6-.6 2.6-1.3" /><path d="M3 21h18" /></>,
  "IconSignature"
);
export const IconCalendar = make(<><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>, "IconCalendar");
export const IconCheck = make(<path d="M4.5 12.5l4.5 4.5L19.5 6.5" />, "IconCheck");
export const IconCross = make(<path d="M6 6l12 12M18 6L6 18" />, "IconCross");
export const IconDot = make(<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />, "IconDot");
export const IconImage = make(<><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="M20.5 16l-5-5-9 8.5" /></>, "IconImage");
export const IconSquare = make(<rect x="4" y="5" width="16" height="14" rx="1.5" />, "IconSquare");
export const IconCircle = make(<ellipse cx="12" cy="12" rx="8.5" ry="7.5" />, "IconCircle");
export const IconEraser = make(<><path d="M7 20h13" /><path d="M5.6 15.4l8.5-8.5a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L13 18.1a3 3 0 0 1-2.1.9H8.1L5.6 16.5a.8.8 0 0 1 0-1.1z" /><path d="M10 11l5 5" /></>, "IconEraser");
export const IconHighlighter = make(<><path d="M15 4.5l4.5 4.5-8 8H7v-4.5l8-8z" /><path d="M7 17l-3 3h6" /></>, "IconHighlighter");
export const IconPen = make(<><path d="M4 20l1.2-4.4L16.6 4.2a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.4 18.8 4 20z" /><path d="M14.5 6.3l3.2 3.2" /></>, "IconPen");
export const IconUndo = make(<><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>, "IconUndo");
export const IconRedo = make(<><path d="M15 14l5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></>, "IconRedo");
export const IconMinus = make(<path d="M5 12h14" />, "IconMinus");
export const IconPlus = make(<path d="M12 5v14M5 12h14" />, "IconPlus");
export const IconDownload = make(<><path d="M12 4v11" /><path d="M7.5 11L12 15.5 16.5 11" /><path d="M5 20h14" /></>, "IconDownload");
export const IconTrash = make(<><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" /><path d="M9 7V4.5h6V7" /></>, "IconTrash");
export const IconCopy = make(<><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" /></>, "IconCopy");
export const IconRotateCw = make(<><path d="M20 5v5h-5" /><path d="M19.5 10A8 8 0 1 0 20 14" /></>, "IconRotateCw");
export const IconRotateCcw = make(<><path d="M4 5v5h5" /><path d="M4.5 10A8 8 0 1 1 4 14" /></>, "IconRotateCcw");
export const IconBold = make(<><path d="M7 5h6a3.5 3.5 0 0 1 0 7H7z" /><path d="M7 12h7a3.5 3.5 0 0 1 0 7H7z" /></>, "IconBold");
export const IconItalic = make(<><path d="M10 5h8M6 19h8M14.5 5l-5 14" /></>, "IconItalic");
export const IconUnderline = make(<><path d="M7 4.5v6a5 5 0 0 0 10 0v-6" /><path d="M5 20h14" /></>, "IconUnderline");
export const IconAlignLeft = make(<path d="M4 6h16M4 10h10M4 14h16M4 18h10" />, "IconAlignLeft");
export const IconAlignCenter = make(<path d="M4 6h16M7 10h10M4 14h16M7 18h10" />, "IconAlignCenter");
export const IconAlignRight = make(<path d="M4 6h16M10 10h10M4 14h16M10 18h10" />, "IconAlignRight");
export const IconChevronDown = make(<path d="M6 9l6 6 6-6" />, "IconChevronDown");
export const IconSidebar = make(<><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M9 4.5v15" /></>, "IconSidebar");
export const IconFilePlus = make(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M12 11v6M9 14h6" /></>, "IconFilePlus");
export const IconFile = make(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></>, "IconFile");
export const IconX = make(<path d="M6 6l12 12M18 6L6 18" />, "IconX");
export const IconUpload = make(<><path d="M12 16V4" /><path d="M8 8l4-4 4 4" /><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></>, "IconUpload");
export const IconInfo = make(<><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>, "IconInfo");
export const IconPrinter = make(<><path d="M7 9V4h10v5" /><rect x="4" y="9" width="16" height="7" rx="1.5" /><path d="M7 14h10v6H7z" /></>, "IconPrinter");
export const IconLayers = make(<><path d="M12 4l8.5 4.5L12 13 3.5 8.5z" /><path d="M3.5 12.5L12 17l8.5-4.5" /></>, "IconLayers");
export const IconKeyboard = make(<><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" /></>, "IconKeyboard");
export const IconFitWidth = make(<><path d="M4 5v14M20 5v14" /><path d="M8 12h8M10 9.5L7.5 12 10 14.5M14 9.5l2.5 2.5-2.5 2.5" /></>, "IconFitWidth");
export const IconSpinner = ({ size = 18, className = "" }: { size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`animate-spin-slow ${className}`} aria-hidden="true">
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.2" opacity="0.25" />
    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);
