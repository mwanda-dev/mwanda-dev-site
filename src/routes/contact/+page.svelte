<script lang="ts">
    import { onMount } from "svelte";
    import { initMaskedTextRevealAfterPreloader } from "#lib/animations/splitReveal.ts";

    let pageEl: HTMLElement | undefined;

    onMount(() => {
        if (!pageEl) return;
        return initMaskedTextRevealAfterPreloader(pageEl);
    });

    const projects = [
        {
            name: "[Project name]",
            outcome:
                "Full design and development of a service-business website with automated enquiry handling.",
        },
        {
            name: "[Project name]",
            outcome: "[One-line outcome]",
        },
        {
            name: "[Project name]",
            outcome: "[One-line outcome]",
        },
    ];
</script>

<div class="page-grid" bind:this={pageEl}>
    <!-- <header class="page-header">
         <div class="page-header-meta">
         <p
         class="label"
         data-split="lines"
         data-split-immediate
         data-split-delay="0.12"
         >
         Mwanda.dev
         </p>
         <p
         class="meta-detail"
         data-split="lines"
         data-split-immediate
         data-split-delay="0.16"
         >
         Selected work &amp; enquiries
         </p>
         </div>

         <h1
         class="page-header-title"
         data-split="letters"
         data-split-immediate
         data-split-delay="0.08"
         >
         Work
         </h1>
         <p
         class="page-header-aside"
         data-split="lines"
         data-split-immediate
         data-split-delay="0.2"
         >
         Selected projects across website design, front-end engineering, and
         automation.
         </p>
         </header>

         <section class="work-section">
         <ul class="work-list">
         {#each projects as project, i}
         <li class="work-item">
         <span class="work-index"
         >{String(i + 1).padStart(2, "0")}</span
         >
         <h2 class="work-title" data-split="words">
         {project.name}
         </h2>
         <p class="work-outcome" data-split="lines">
         {project.outcome}
         </p>
         </li>
         {/each}
         </ul>
         <p class="note" data-split="lines">
         More detailed case studies available on request.
         </p>
         </section>
    -->
    <section class="section">
        <div class="section-head">
            <span class="section-index">01</span>
            <h2 class="section-title" data-split="words">About the practice</h2>
        </div>
        <div class="section-body text-block">
            <p class="text-lead" data-split="words">
                I operate as a sole trader. That means you work directly with
                the person designing and building the work.
            </p>
            <p data-split="lines">
                Decisions are fast. Responsibility is clear. The work is mine
                from first conversation to final delivery.
            </p>
            <p data-split="lines">
                I focus on sites and systems that need both visual quality and
                technical reliability. Most of the work sits at the intersection
                of design, front-end development, and practical automation.
            </p>
        </div>
    </section>

    <section class="section">
        <div class="section-head">
            <span class="section-index">02</span>
            <h2 class="section-title" data-split="words">Contact</h2>
        </div>
        <div class="section-body text-block">
            <p>
                <span class="contact-links">
                    <a href="mailto:hello@mwanda.dev" class="contact-email"
                        >hello@mwanda.dev</a
                    >
                    <a
                        href="https://wa.me/260771327426"
                        class="contact-whatsapp"
                        target="_blank"
                        rel="noopener noreferrer"
                    >WhatsApp</a>
                </span><br />
                Lusaka, Zambia<br />
                Available for remote work and local clients.
            </p>
            <p data-split="lines">
                Prefer a short message with context — what you’re trying to
                achieve, timeline, any constraints. I’ll reply with a clear next
                step within a working day.
            </p>
        </div>
    </section>
</div>
