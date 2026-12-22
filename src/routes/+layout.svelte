<script lang="ts">
    import "./layout.css";
    import "lenis/dist/lenis.css";
    import favicon from "#lib/assets/favicon.svg";
    import { page } from "$app/state";
    import { onMount } from "svelte";
    import Lenis from "lenis";
    import gsap from "gsap";
    import { ScrollTrigger } from "gsap/ScrollTrigger";
    import { SplitText } from "gsap/SplitText";
    import { CustomEase } from "gsap/CustomEase";
    import { initMaskedTextReveal } from "#lib/animations/splitReveal.ts";
    import type { LayoutProps } from "./$types";

    let { children }: LayoutProps = $props();
    let navEl: HTMLElement | undefined;
    let shellEl: HTMLElement | undefined;
    let footerWordmarkEl: HTMLElement | undefined;

    onMount(() => {
        gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase);
        if (!CustomEase.get("osmo-ease")) {
            CustomEase.create("osmo-ease", "0.625, 0.05, 0, 1");
        }

        const lenis = new Lenis();

        lenis.on("scroll", ScrollTrigger.update);

        const updateLenis = (time: number) => {
            lenis.raf(time * 1000);
        };

        gsap.ticker.add(updateLenis);
        gsap.ticker.lagSmoothing(0);

        const cleanupNavReveal = navEl ? initMaskedTextReveal(navEl) : () => {};

        let footerSplit: SplitText | undefined;
        let footerTrigger: ScrollTrigger | undefined;
        let footerTween: gsap.core.Tween | undefined;

        if (footerWordmarkEl && shellEl) {
            footerSplit = SplitText.create(footerWordmarkEl, {
                type: "chars",
                mask: "lines",
                charsClass: "letter",
            });

            gsap.set(footerSplit.chars, { yPercent: 110 });

            footerTrigger = ScrollTrigger.create({
                trigger: shellEl,
                start: "bottom bottom",
                onEnter: () => {
                    footerTween?.kill();
                    if (!footerSplit) return;
                    footerTween = gsap.fromTo(
                        footerSplit.chars,
                        { yPercent: 110 },
                        {
                            yPercent: 0,
                            duration: 0.7,
                            stagger: 0.025,
                            ease: "osmo-ease",
                        },
                    );
                },
                onLeaveBack: () => {
                    footerTween?.kill();
                    if (!footerSplit) return;
                    gsap.set(footerSplit.chars, { yPercent: 110 });
                },
            });
        }

        return () => {
            footerTrigger?.kill();
            footerTween?.kill();
            footerSplit?.revert();
            cleanupNavReveal();
            gsap.ticker.remove(updateLenis);
            lenis.destroy();
        };
    });
</script>

<svelte:head>
    <link rel="icon" href={favicon} />
</svelte:head>

<svg class="grain" aria-hidden="true" width="100%" height="100%">
    <filter id="grain-filter">
        <feTurbulence
            type="fractalNoise"
            baseFrequency="0.8"
            numOctaves="4"
            stitchTiles="stitch"
        />
    </filter>
    <rect width="100%" height="100%" filter="url(#grain-filter)" />
</svg>

<div class="page-shell" bind:this={shellEl}>
    <header class="site-nav page-grid" bind:this={navEl}>
        <div class="site-nav-inner">
            <a href="/" class="site-brand">
                <span data-split="letters" data-split-immediate>MWANDA.DEV</span
                >
            </a>
            <nav class="site-links" aria-label="Primary">
                <a
                    href="/"
                    aria-current={page.url.pathname === "/"
                        ? "page"
                        : undefined}
                >
                    <span
                        data-split="letters"
                        data-split-immediate
                        data-split-delay="0.06">Index</span
                    >
                </a>
                <a
                    href="/contact"
                    aria-current={page.url.pathname === "/contact"
                        ? "page"
                        : undefined}
                >
                    <span
                        data-split="letters"
                        data-split-immediate
                        data-split-delay="0.1">Work &amp; Contact</span
                    >
                </a>
            </nav>
        </div>
    </header>

    <main>
        {@render children()}
    </main>
</div>

<footer class="site-footer-reveal page-grid">
    <div class="site-footer-inner">
        <div class="footer-meta">
            <p class="footer-left">Mwanda.dev</p>
            <p class="footer-right">Lusaka, Zambia — Remote &amp; local</p>
        </div>
        <p
            class="footer-wordmark"
            aria-hidden="true"
            bind:this={footerWordmarkEl}
        >
            MWANDA.DEV
        </p>
    </div>
</footer>
