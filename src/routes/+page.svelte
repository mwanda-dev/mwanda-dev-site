<script lang="ts">
    import { onMount } from "svelte";
    import { initMaskedTextRevealAfterPreloader } from "#lib/animations/splitReveal.ts";

    let pageEl: HTMLElement | undefined;

    onMount(() => {
        if (!pageEl) return;
        return initMaskedTextRevealAfterPreloader(pageEl);
    });

    const capabilities = [
        "Custom websites designed to look right on mobile and desktop",
        "Landing pages, media kits, and link hubs for creators",
        "Enquiry, booking, and onboarding flows",
        "Automated follow-ups and personalized or styled email",
        "Simple tools to keep recurring work out of your inbox",
        "Updates and improvements after launch",
    ];
</script>

<div class="page-grid" bind:this={pageEl}>
    <header class="hero">
        <div class="hero-meta">
            <p
                class="meta-detail"
                data-split="lines"
                data-split-immediate
                data-split-delay="0.16"
            >
                Websites &amp; business systems
            </p>
        </div>

        <h1
            class="title hero-title"
            data-split="letters"
            data-split-immediate
            data-split-delay="0.08"
        >
            Websites that match<br />
            your level.
        </h1>

        <div class="hero-foot">
            <p
                class="hero-foot-note"
                data-split="lines"
                data-split-immediate
                data-split-delay="0.28"
            >
                Lusaka, Zambia — local &amp; remote
            </p>
            <p
                class="lede"
                data-split="lines"
                data-split-immediate
                data-split-delay="0.22"
            >
                For creators with an audience and businesses with real
                customers, so you stop running everything out of your DMs.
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
                If you're already getting attention or serving clients, your
                website should reflect that.
            </p>
            <p data-split="lines">
                Nothing gets pulled off a shelf. Your site, your booking flow,
                and the emails people get after reaching out are all built
                around how you actually talk and work, so every touchpoint feels
                unmistakably yours.
            </p>
            <p data-split="lines">
                Most websites are just a nicer business card sitting next to a
                messy inbox. I build yours as the center of how everything runs:
                someone lands on the page, books or buys, gets a reply that
                actually sounds like you, and never hits a generic form or dead
                end. When the site and the systems behind it are shaped around
                you from scratch, the whole thing feels less like "a website"
                and more like your own corner of the internet.
            </p>
            <!-- <p data-split="lines">
                 Because one person handles both the design and the technical
                 side, nothing gets lost in handoff.
                 </p> -->
        </div>
    </section>

    <section class="section">
        <div class="section-head">
            <span class="section-index">02</span>
            <h2 class="section-title" data-split="words">Who this is for</h2>
        </div>
        <div class="section-body text-block">
            <p class="text-lead" data-split="words">
                I work with creators and influencers who want to own their
                audience instead of relying entirely on social algorithms, along
                with local service businesses that are tired of handling every
                enquiry by hand.
            </p>
            <p data-split="lines">
                If you're a founder with a real offer already in motion, that
                works too. I'm not a fit for idea-stage pitches, equity deals,
                or quick non-quality jobs.
            </p>
        </div>
    </section>

    <section class="section">
        <div class="section-head">
            <span class="section-index">03</span>
            <h2 class="section-title" data-split="words">What I build</h2>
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
            Already have an audience or a running business and want a better
            setup behind it?
        </p>
        <div class="cta-action">
            <a href="/contact" class="text-link">Get in touch →</a>
        </div>
    </section>
</div>
