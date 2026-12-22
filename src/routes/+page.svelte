<script lang="ts">
    import { onMount } from "svelte";
    import { initMaskedTextRevealAfterPreloader } from "#lib/animations/splitReveal.ts";

    let pageEl: HTMLElement | undefined;

    onMount(() => {
        if (!pageEl) return;
        return initMaskedTextRevealAfterPreloader(pageEl);
    });

    const capabilities = [
        "Custom website design and development",
        "Semantic, accessible front-end",
        "Brand-sensitive visual systems",
        "Workflow and process automation",
        "Lightweight internal tools and integrations",
        "Ongoing refinement after launch",
    ];
</script>

<div class="page-grid" bind:this={pageEl}>
    <header class="hero">
        <div class="hero-meta">
            <!-- <p
                 class="label"
                 data-split="lines"
                 data-split-immediate
                 data-split-delay="0.12"
                 >
                 Mwanda.dev
                 </p> -->
            <p
                class="meta-detail"
                data-split="lines"
                data-split-immediate
                data-split-delay="0.16"
            >
                Web design, Engineering &amp; Automation
            </p>
        </div>

        <h1
            class="title hero-title"
            data-split="letters"
            data-split-immediate
            data-split-delay="0.08"
        >
            Architecture &amp; Construction<br />
            for the Modern Web.
        </h1>

        <div class="hero-foot">
            <p
                class="hero-foot-note"
                data-split="lines"
                data-split-immediate
                data-split-delay="0.28"
            >
                Lusaka, Zambia — Remote &amp; local
            </p>
            <p
                class="lede"
                data-split="lines"
                data-split-immediate
                data-split-delay="0.22"
            >
                Automations that remove friction.<br />
                One person. Full accountability.
            </p>
        </div>
    </header>

    <section class="section">
        <div class="section-head">
            <span class="section-index">01</span>
            <h2 class="section-title" data-split="words">What I do</h2>
        </div>
        <div class="section-body text-block">
            <p class="text-lead" data-split="words">
                Most clients come to me because they need both the surface and
                the system.
            </p>
            <p data-split="lines">
                Websites designed and built by the same person — no handoff
                gaps. Automations that handle the repetitive work: form
                processing, data flows, notifications, internal tools, content
                pipelines.
            </p>
            <p data-split="lines">
                Clean, maintainable code and considered visual systems so the
                result still works and still looks intentional a year later.
            </p>
        </div>
    </section>

    <section class="section">
        <div class="section-head">
            <span class="section-index">02</span>
            <h2 class="section-title" data-split="words">How it works</h2>
        </div>
        <div class="section-body text-block">
            <p class="text-lead" data-split="words">
                You talk to me. I scope it. I design it. I build it. I hand it
                over with documentation and, where useful, the automations that
                make it sustainable.
            </p>
            <p data-split="lines">
                No large team. No account managers. Direct communication and
                clear delivery.
            </p>
        </div>
    </section>

    <section class="section">
        <div class="section-head">
            <span class="section-index">03</span>
            <h2 class="section-title" data-split="words">Capabilities</h2>
        </div>
        <div class="section-body">
            <ul class="capability-list">
                {#each capabilities as item, i}
                    <li>
                        <span class="item-index"
                            >{String(i + 1).padStart(2, "0")}</span
                        >
                        <span data-split="lines">{item}</span>
                    </li>
                {/each}
            </ul>
        </div>
    </section>

    <section class="cta">
        <p class="cta-copy" data-split="lines">
            If you have a site that needs to be designed and built properly, or
            processes that should run without constant attention —
        </p>
        <div class="cta-action">
            <a href="/contact" class="text-link">Get in touch →</a>
        </div>
    </section>
</div>
