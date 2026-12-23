import {
  ArchiveIcon,
  BellIcon,
  BookOpenIcon,
  BotIcon,
  BrainIcon,
  FileCode2Icon,
  FileSearch2Icon,
  GraduationCapIcon,
  ImageIcon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  PlugIcon,
  SlidersHorizontalIcon,
  TerminalSquareIcon,
  WrenchIcon,
} from "lucide-react";

import type { ContextCategoryId } from "./contextPalette";

export function ContextCategoryIcon({
  category,
  className,
  color,
  opacity,
}: {
  readonly category: ContextCategoryId;
  readonly className?: string;
  readonly color?: string;
  readonly opacity?: number;
}) {
  const style = color !== undefined || opacity !== undefined ? { color, opacity } : undefined;
  const props = {
    className: className ?? "size-3.5 shrink-0",
    style,
    "aria-hidden": true as const,
  };

  switch (category) {
    case "compaction":
      return <ArchiveIcon {...props} />;
    case "reasoning":
      return <BrainIcon {...props} />;
    case "shell":
      return <TerminalSquareIcon {...props} />;
    case "read":
      return <FileSearch2Icon {...props} />;
    case "files":
      return <FileCode2Icon {...props} />;
    case "agents":
      return <BotIcon {...props} />;
    case "tools":
      return <WrenchIcon {...props} />;
    case "media":
      return <ImageIcon {...props} />;
    case "chat":
      return <MessageSquareIcon {...props} />;
    case "notices":
      return <BellIcon {...props} />;
    case "skills":
      return <GraduationCapIcon {...props} />;
    case "rules":
      return <BookOpenIcon {...props} />;
    case "mcp":
      return <PlugIcon {...props} />;
    case "system":
      return <SlidersHorizontalIcon {...props} />;
    case "unattributed":
      return <MoreHorizontalIcon {...props} />;
  }
}

export function ContextRingGlyph({
  percentage,
  size = 16,
  strokeWidth = 2,
  className,
}: {
  readonly percentage: number | null;
  readonly size?: number;
  readonly strokeWidth?: number;
  readonly className?: string;
}) {
  const clamped = percentage === null ? 0 : Math.max(0, Math.min(100, percentage));
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);
  const strokeToneClass =
    clamped >= 90 ? "text-error" : clamped >= 80 ? "text-warning" : "text-foreground/85";

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={className ?? "shrink-0 -rotate-90"}
      aria-hidden
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        className="text-muted-foreground/25"
      />
      {clamped > 0 ? (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className={strokeToneClass}
        />
      ) : null}
    </svg>
  );
}
