import { cn } from "@/lib/utils";

export function JarvisLogo({
  className,
  animated = false,
}: {
  className?: string;
  animated?: boolean;
}) {
  return (
    <div
      className={cn(
        "relative grid shrink-0 place-items-center rounded-[28%] bg-gradient-to-br from-indigo-600 via-violet-600 to-cyan-500 text-white shadow-lg shadow-indigo-500/20",
        className,
      )}
      aria-hidden="true"
    >
      <span className="absolute inset-[7%] rounded-[24%] border border-white/25" />
      <span
        className={cn(
          "absolute inset-[17%] rounded-full border border-dashed border-white/40",
          animated && "animate-spin-slow",
        )}
      />
      <span className="relative text-[0.58em] font-black tracking-[-0.08em]">J</span>
      <span className="absolute right-[16%] top-[16%] h-[10%] w-[10%] rounded-full bg-cyan-200 shadow-[0_0_12px_rgba(165,243,252,0.95)]" />
    </div>
  );
}

export function ThinkingOrb({ className }: { className?: string }) {
  return (
    <div className={cn("relative grid place-items-center", className)}>
      <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-indigo-400/25 via-violet-300/20 to-cyan-300/30 blur-2xl" />
      <div className="jarvis-orb absolute inset-[7%] rounded-full" />
      <div className="absolute inset-[20%] rounded-full border border-white/60 bg-white/20 backdrop-blur-sm" />
      <div className="absolute inset-[31%] rounded-full bg-white/75 shadow-inner" />
    </div>
  );
}