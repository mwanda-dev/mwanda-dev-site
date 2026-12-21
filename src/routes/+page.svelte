<script lang="ts">
    import { onMount } from "svelte";
    import gsap from "gsap";
    import { SplitText } from "gsap/all";

    onMount(() => {
        gsap.registerPlugin(SplitText);

        SplitText.create(".title", {
            type: "words, lines",
            autoSplit: true,
            onSplit(self) {
                return gsap.from(self.words, {
                    yPercent: 100,
                    duration: 1,
                    ease: "expo.out",
                    autoAlpha: 0,
                    stagger: 0.06,
                });
            },
        });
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

<div class="page-grid">
    <header class="hero">
        <div class="hero-meta">
            <p class="label">Mwanda.dev</p>
            <p class="meta-detail">Web design, engineering &amp; automation</p>
        </div>

        <h1 class="title hero-title">
            Design &amp; build<br />
            for the web.
        </h1>

        <div class="hero-foot">
            <p class="hero-foot-note">Lusaka, Zambia — Remote &amp; local</p>
            <p class="lede">
                Automations that remove friction.<br />
                One person. Full accountability.
            </p>
        </div>
    </header>

    <section class="section">
        <div class="section-head">
            <span class="section-index">01</span>
            <h2 class="section-title">What I do</h2>
        </div>
        <div class="section-body text-block">
            <p class="text-lead">
                Most clients come to me because they need both the surface and
                the system.
            </p>
            <p>
                Websites designed and built by the same person — no handoff
                gaps. Automations that handle the repetitive work: form
                processing, data flows, notifications, internal tools, content
                pipelines.
            </p>
            <p>
                Clean, maintainable code and considered visual systems so the
                result still works and still looks intentional a year later.
            </p>
        </div>
    </section>

    <section class="section">
        <div class="section-head">
            <span class="section-index">02</span>
            <h2 class="section-title">How it works</h2>
        </div>
        <div class="section-body text-block">
            <p class="text-lead">
                You talk to me. I scope it. I design it. I build it. I hand it
                over with documentation and, where useful, the automations that
                make it sustainable.
            </p>
            <p>
                No large team. No account managers. Direct communication and
                clear delivery.
            </p>
        </div>
    </section>

    <section class="section">
        <div class="section-head">
            <span class="section-index">03</span>
            <h2 class="section-title">Capabilities</h2>
        </div>
        <div class="section-body">
            <ul class="capability-list">
                {#each capabilities as item, i}
                    <li>
                        <span class="item-index"
                            >{String(i + 1).padStart(2, "0")}</span
                        >
                        <span>{item}</span>
                    </li>
                {/each}
            </ul>
        </div>
    </section>

    <section class="cta">
        <p class="cta-copy">
            If you have a site that needs to be designed and built properly, or
            processes that should run without constant attention —
        </p>
        <div class="cta-action">
            <a href="/contact" class="text-link">Get in touch →</a>
        </div>
    </section>
</div>
