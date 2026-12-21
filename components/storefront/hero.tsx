"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import hoodieClosed from "@/assets/hoodie-opening/closed.webp";
import { useK52Entry } from "@/components/gb-constructor/K52Entry";
import { openModelPicker } from "@/components/gb-constructor/ModelPicker";
import { routes } from "@/lib/contracts";
import { partnerEmailDestination } from "@/lib/partner-email-route";
import { AboutDrawer } from "./about-drawer";
import { HoodInscription } from "./hood-inscription";
import styles from "./storefront.module.css";

const openingDuration = 520;
const partnerStartupTimeout = 1100;
const partnerPlaybackGrace = 1300;
const partnerOpeningTimeout = 3600;
const staticOpeningDuration = 220;
const aboutEntry = "dropzoneAbout";
const photoSizes = "(width < 640px) 100vw, (width < 768px) 445px, 371px";
const actions = [
  { href: routes.chooseModel, direction: "left", label: ["Создать", "вещь"] },
  { href: routes.about, direction: "right", label: ["Стать", "партнёром"] },
] as const;

type HeroAction = (typeof actions)[number];
type Direction = HeroAction["direction"];

function normalizeCatalogLocation() {
  const location = new URL(window.location.href);
  if (location.pathname === routes.home && location.hash === "#catalog") {
    // Keep an old catalog fragment from restoring an anchor scroll when About closes.
    location.hash = "";
    window.history.replaceState(window.history.state, "", location);
  }
  return location;
}

export function StorefrontHero() {
  const direct = useK52Entry();
  const router = useRouter();
  const [aboutOpen, setAboutOpen] = useState(false);
  const [emailReturn, setEmailReturn] = useState<string | null>(null);
  const [opening, setOpening] = useState<Direction | null>(null);
  const [playing, setPlaying] = useState<Direction | null>(null);
  const partnerTrigger = useRef<HTMLAnchorElement>(null);
  const videos = useRef<Record<Direction, HTMLVideoElement | null>>({ left: null, right: null });
  const createNavigation = useRef<number | null>(null);
  const pendingAbout = useRef<{ timer: number; started: boolean; deadline: number } | null>(null);

  useEffect(() => {
    function clearPendingNavigation() {
      if (createNavigation.current !== null) {
        window.clearTimeout(createNavigation.current);
        createNavigation.current = null;
      }
      if (pendingAbout.current) {
        window.clearTimeout(pendingAbout.current.timer);
        pendingAbout.current = null;
      }
    }

    function syncLocation() {
      const location = normalizeCatalogLocation();
      const about = location.pathname === routes.home && location.searchParams.get("about") === "1";
      setAboutOpen(about);
      setEmailReturn(about && location.searchParams.get("step") === "email"
        ? partnerEmailDestination(location.searchParams.get("next"))
        : null);
      setOpening(null);
      clearPendingNavigation();
    }

    syncLocation();
    window.addEventListener("popstate", syncLocation);
    return () => {
      window.removeEventListener("popstate", syncLocation);
      clearPendingNavigation();
    };
  }, []);

  useEffect(() => {
    router.prefetch(routes.partnerIntro);
  }, [router]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const video of Object.values(videos.current)) {
      if (!video) continue;
      video.preload = "auto";
      video.load();
    }
  }, []);

  useEffect(() => {
    if (opening === null) {
      for (const video of Object.values(videos.current)) video?.pause();
    }
  }, [opening]);

  function playOpening(direction: Direction, onUnavailable?: () => void) {
    setOpening(direction);
    setPlaying(null);
    const video = videos.current[direction];
    if (!video) {
      onUnavailable?.();
      return;
    }

    video.muted = true;
    if (video.currentTime > 0) video.currentTime = 0;
    // The still image remains in place if playback is blocked.
    void video.play().catch(() => onUnavailable?.());
  }

  function showAbout() {
    const location = normalizeCatalogLocation();
    if (location.pathname !== routes.home) {
      setOpening(null);
      return;
    }
    location.searchParams.set("about", "1");
    window.history.pushState({ [aboutEntry]: true }, "", location);
    setEmailReturn(null);
    setAboutOpen(true);
  }

  function finishPartnerOpening(ended = false) {
    const attempt = pendingAbout.current;
    if (!attempt) return;
    window.clearTimeout(attempt.timer);
    pendingAbout.current = null;

    if (!ended) {
      videos.current.right?.pause();
      setOpening(null);
    }
    showAbout();
  }

  function onOpeningPlaying(direction: Direction, video: HTMLVideoElement) {
    setPlaying(direction);
    const attempt = pendingAbout.current;
    if (direction !== "right" || !attempt) return;

    attempt.started = true;
    window.clearTimeout(attempt.timer);
    const remainingPlayback = Number.isFinite(video.duration)
      ? Math.max(0, video.duration - video.currentTime) * 1000
      : openingDuration;
    // A resumed clip gets time to finish, while repeated buffering still has a deadline.
    const timeout = Math.min(remainingPlayback + partnerPlaybackGrace, attempt.deadline - performance.now());
    attempt.timer = window.setTimeout(
      () => finishPartnerOpening(),
      Math.max(0, timeout),
    );
  }

  function startOpening(event: { preventDefault: () => void }, action: HeroAction) {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (action.direction === "right") {
      event.preventDefault();
      if (aboutOpen || opening || pendingAbout.current) return;
      if (reduceMotion) {
        showAbout();
        return;
      }

      const attempt = {
        timer: window.setTimeout(() => finishPartnerOpening(), partnerStartupTimeout),
        started: false,
        deadline: performance.now() + partnerOpeningTimeout,
      };
      pendingAbout.current = attempt;
      playOpening("right", () => {
        if (pendingAbout.current !== attempt || attempt.started) return;
        window.clearTimeout(attempt.timer);
        attempt.timer = window.setTimeout(() => finishPartnerOpening(), staticOpeningDuration);
      });
      return;
    }

    event.preventDefault();
    if (opening || aboutOpen) return;
    if (reduceMotion) {
      openModelPicker();
      return;
    }

    playOpening("left");
    createNavigation.current = window.setTimeout(() => {
      createNavigation.current = null;
      setOpening(null);
      openModelPicker();
    }, openingDuration);
  }

  function closeAbout() {
    if (!aboutOpen) return;
    setAboutOpen(false);
    setOpening(null);
    if (window.history.state?.[aboutEntry]) {
      window.history.back();
    } else {
      const location = new URL(window.location.href);
      location.searchParams.delete("about");
      if (emailReturn) {
        location.searchParams.delete("step");
        location.searchParams.delete("next");
      }
      window.history.replaceState(null, "", location);
    }
  }

  return (
    <section className={styles.hero} aria-labelledby="home-title">
      <div className={`dz-grid ${styles.heroStudio}`}>
        <div className={styles.heroPhoto}>
          <div className={styles.heroPhotograph} data-opening={opening || undefined}>
            <Image src={hoodieClosed} alt="Графитовое худи на молнии" fill sizes={photoSizes} fetchPriority="high" loading="eager" unoptimized />
            {actions.map(({ direction }) => (
              <video
                key={direction}
                ref={(video) => { videos.current[direction] = video; }}
                src={`/storefront/hoodie-open-${direction}.mp4`}
                preload="none"
                muted
                playsInline
                aria-hidden="true"
                data-playing={opening === direction && playing === direction ? true : undefined}
                onPlaying={(event) => onOpeningPlaying(direction, event.currentTarget)}
                onEnded={direction === "right" ? () => finishPartnerOpening(true) : undefined}
              />
            ))}
          </div>
          {!opening && !aboutOpen && <HoodInscription />}
          {actions.map((action) => (
            <Link
              key={action.direction}
              href={direct && action.direction === "left" ? routes.newItem(6, false) : action.href}
              ref={action.direction === "right" ? partnerTrigger : undefined}
              scroll={false}
              prefetch={false}
              aria-label={action.label.join(" ")}
              aria-haspopup={direct && action.direction === "left" ? undefined : "dialog"}
              aria-expanded={action.direction === "right" ? aboutOpen : undefined}
              tabIndex={0}
              className={styles.heroAction}
              data-direction={action.direction}
              onNavigate={direct && action.direction === "left" ? undefined : event => startOpening(event, action)}
            >
              <span className={styles.heroActionLabel} aria-hidden="true">
                <span>{action.label[0]}<br />{action.label[1]}</span>
              </span>
            </Link>
          ))}
        </div>
      </div>
      <div className={styles.heroCopy}>
        <h1 id="home-title" className={styles.heroTitle} aria-label="Ателье Коллаба">
          <span>АТЕЛЬЕ</span>{" "}
          <span className={styles.heroTitleBar} aria-hidden="true" />
          <span className={styles.heroTitleEnd}>КОЛЛАБА</span>
        </h1>
      </div>
      <AboutDrawer
        open={aboutOpen}
        onClose={closeAbout}
        trigger={partnerTrigger}
        startWithEmail={emailReturn !== null}
        returnAfterEmail={emailReturn ?? undefined}
      />
    </section>
  );
}
