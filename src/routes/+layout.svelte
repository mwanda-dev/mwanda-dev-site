<script lang="ts">
    import "./layout.css";
    import "lenis/dist/lenis.css";
    import favicon from "#lib/assets/favicon.svg";
    import { page } from "$app/state";
    import { onMount } from "svelte";
    import Lenis from "lenis";
    import gsap from "gsap";
    import { ScrollTrigger } from "gsap/ScrollTrigger";
    import type { LayoutProps } from "./$types";

    let { children }: LayoutProps = $props();

    onMount(() => {
        gsap.registerPlugin(ScrollTrigger);

        const lenis = new Lenis();

        lenis.on("scroll", ScrollTrigger.update);

        const updateLenis = (time: number) => {
            lenis.raf(time * 1000);
        };

        gsap.ticker.add(updateLenis);
        gsap.ticker.lagSmoothing(0);

        return () => {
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
            numOctaves="3"
            stitchTiles="stitch"
        />
    </filter>
    <rect width="100%" height="100%" filter="url(#grain-filter)" />
</svg>

<div class="page-shell">
    <header class="site-nav page-grid">
        <div class="site-nav-inner">
            <a href="/" class="site-brand">Mwanda.dev</a>
            <nav class="site-links" aria-label="Primary">
                <a href="/" aria-current={page.url.pathname === "/" ? "page" : undefined}>Index</a>
                <a href="/contact" aria-current={page.url.pathname === "/contact" ? "page" : undefined}>Work &amp; Contact</a>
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
        <p class="footer-wordmark" aria-hidden="true">MWANDA.DEV</p>
    </div>
</footer>
