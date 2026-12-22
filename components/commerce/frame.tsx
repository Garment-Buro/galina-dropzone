import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { routes } from "@/lib/contracts";
import { cn } from "@/lib/utils";

export function CommerceFrame({
  title,
  backHref,
  backLabel,
  onExit,
  surface,
  narrow,
  mainClassName,
  badge = "Демо",
  children,
}: {
  title: string;
  backHref: string;
  backLabel: string;
  onExit?: () => void;
  surface?: "cabinet";
  narrow?: boolean;
  mainClassName?: string;
  badge?: string;
  children: ReactNode;
}) {
  return (
    <>
      <header className="border-b border-border">
        <div className="dz-shell grid h-[62px] grid-cols-[1fr_auto_1fr] items-center px-4 sm:px-8">
          <Button
            variant="ghost"
            size="icon"
            className="size-11 justify-self-start hover:bg-muted"
            aria-label={backLabel}
            title={backLabel}
            onClick={onExit}
            render={onExit ? undefined : <Link href={backHref} />}
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
          {onExit ? (
            <button type="button" className="cursor-pointer text-center text-xs font-extrabold tracking-[0.16em]" onClick={onExit}>
              АТЕЛЬЕ КОЛЛАБА
            </button>
          ) : (
            <Link className="text-center text-xs font-extrabold tracking-[0.16em]" href={routes.home}>АТЕЛЬЕ КОЛЛАБА</Link>
          )}
          <span className="dz-label justify-self-end text-muted-foreground">{badge}</span>
        </div>
      </header>
      <main className={cn("dz-page pb-12", narrow && "max-w-[47rem]", mainClassName)} data-page-surface={surface}>
        <h1 className="mb-7 text-[clamp(2rem,5vw,3.35rem)] leading-[1.04] font-extrabold tracking-[-0.065em]">
          {title}
        </h1>
        {children}
      </main>
    </>
  );
}

export function ActionLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Button
      className="dz-primary w-full justify-between gap-3 whitespace-normal text-left"
      render={<Link href={href} />}
    >
      {children}
      <ArrowRight aria-hidden="true" />
    </Button>
  );
}

export function CommerceError({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-lg border border-destructive/35 px-4 py-3 text-sm text-destructive-foreground">
      {message}
    </p>
  );
}
