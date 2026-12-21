<script lang="ts">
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

<div class="page-grid">
    <header class="page-header">
        <div class="page-header-meta">
            <p class="label">Mwanda.dev</p>
            <p class="meta-detail">Selected work &amp; enquiries</p>
        </div>

        <h1 class="page-header-title">Work</h1>
        <p class="page-header-aside">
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
                    <h2 class="work-title">{project.name}</h2>
                    <p class="work-outcome">{project.outcome}</p>
                </li>
            {/each}
        </ul>
        <p class="note">More detailed case studies available on request.</p>
    </section>

    <section class="section">
        <div class="section-head">
            <span class="section-index">01</span>
            <h2 class="section-title">About the practice</h2>
        </div>
        <div class="section-body text-block">
            <p class="text-lead">
                I operate as a sole trader. That means you work directly with
                the person designing and building the work.
            </p>
            <p>
                Decisions are fast. Responsibility is clear. The work is mine
                from first conversation to final delivery.
            </p>
            <p>
                I focus on sites and systems that need both visual quality and
                technical reliability. Most of the work sits at the intersection
                of design, front-end development, and practical automation.
            </p>
        </div>
    </section>

    <section class="section">
        <div class="section-head">
            <span class="section-index">02</span>
            <h2 class="section-title">Contact</h2>
        </div>
        <div class="section-body text-block">
            <p>
                <a href="mailto:you@example.com" class="contact-email"
                    >you@example.com</a
                ><br />
                Lusaka, Zambia<br />
                Available for remote work and local clients.
            </p>
            <p>
                Prefer a short message with context — what you’re trying to
                achieve, timeline, any constraints. I’ll reply with a clear next
                step within a working day.
            </p>
        </div>
    </section>
</div>
