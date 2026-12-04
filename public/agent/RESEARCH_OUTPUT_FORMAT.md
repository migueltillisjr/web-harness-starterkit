# Lead research output framework

Use this single-file format for the research requested in [PROMPT.md](./PROMPT.md). Replace bracketed fields for each run. The example at the end is fictional and illustrates the format; it is not a source of leads or verified facts.

## Output contract

- Use the requested lead type from the application prompt to qualify prospects and tailor ranking, service suggestions, and outreach. Custom criteria replace the default consulting scope. Record the criteria in the report; default to AI, workflow automation, and cloud infrastructure consulting only when none are supplied. The consulting examples below are illustrative, not restrictions on custom searches.

- Return one self-contained Markdown report, with up to 20 qualified businesses and personalized outreach drafts for the five strongest prospects (or all prospects if fewer than five qualify).
- Include only businesses reasonably verified within the requested radius. Return fewer leads when evidence is insufficient; never fill the list with guesses.
- Cite direct public sources beside the facts they support. Record when each source was checked and distinguish that from its publication date.
- Use public business contact details only. Name a decision-maker only when a public source documents the role; do not assume purchasing authority.
- Keep the report, distance inputs, verification limitations, exclusions, ranking rationale, and drafts in this file. Do not reference a separate dataset unless one is actually supplied.
- Research and draft only. Do not contact businesses, submit forms, or make ROI promises.

## HTML presentation and artifact order

Create and present the output files in this order: `leads.html`, `research.html`, `leads.csv`, `leads.md`, `RESEARCH.md`. List and link the two HTML files first in the final response and register them first when artifact tools are available. Each HTML file must be self-contained, with embedded CSS and no external font, script, or stylesheet dependencies. Preserve the Markdown/CSV facts, source links, dates, caveats, and report sections in the corresponding HTML output.

Match the research site's visual style: dark forest background `#101713`, panel background `#19231c`, primary text `#ecf0e9`, secondary text `#b1bfb6`, mint accent `#bce8c5`, and subtle borders `#435849`. Use mint for links, focus outlines, and modest highlights; keep body text high contrast. Use the system sans-serif font stack, `1rem` body text, at least `.875rem` supporting text, and `1.6` line height. Use clear headings, generous spacing, rounded panels, and a centered content area. Keep tables readable on mobile with labeled horizontal scrolling containers or responsive lead cards; do not shrink text to fit. Include a viewport meta tag, semantic headings and table headers, visible keyboard focus, and text labels for priority rather than color alone.

## Report template

The report template below describes content shared by the Markdown and HTML reports.

### [Area] — [Requested lead type] leads

**Checked:** [YYYY-MM-DD, timezone]. **Center:** [city / ZIP / address and resolved latitude, longitude]. **Radius:** [20] miles. **Qualified leads:** [N, maximum 20]. **Scope:** [Requested lead type and target criteria; default to AI, workflow automation, and cloud infrastructure consulting if absent].

**Location basis:** [Device coordinates and reported accuracy, or geocoded location with source and precision]. If the center cannot be resolved reliably, request a usable location before screening businesses.

Research and outreach drafts only; no outreach performed.


| Business / center | Address or location | Latitude | Longitude | Coordinate source and precision | Estimated straight-line distance | Radius assessment |
|---|---|---|---|---|---|---|
| Search center | [Origin] | [Latitude] | [Longitude] | [Source; device/geocode accuracy] | — | — |
| [Business] | [Public address; physical/mailing] | [Latitude] | [Longitude] | [Source link; precision and uncertainty] | [~X miles] | [Within radius, with basis] |

### Ranking method

Score each dimension from 1–5, for a maximum of 15. Explain scores using the available evidence; a high score does not imply intent to buy.

| Dimension | 1 | 3 | 5 |
|---|---|---|---|
| Qualification evidence | Minimal qualifying detail | Specific public evidence of the requested criteria | Strong direct evidence of the requested criteria or need; for default consulting, explicit manual steps or stated operational friction |
| Target / service fit | Broad or uncertain scope | Plausible match or discovery topic | Direct match to requested lead criteria and, when applicable, a bounded project tied to observed needs |
| Contact accessibility | Limited public business route | Verified general office or contact form | Public business email/phone and documented relevant role |

Use 2 or 4 for intermediate evidence. Exclude unqualified businesses regardless of score. Rank by total, then evidence strength and practical scope. Set **High** for 14–15, **Medium-high** for 12–13, and **Medium** for 3–11. These are research priorities, not sales probabilities.

### Ranked lead list

Repeat the following row for each qualified lead. Keep the eight columns below. Include checked dates, relevant roles, limitations, and score components within the applicable cells.

| Business | Industry | Location and distance | Website | Observed need and source | Proposed service | Public business contact | Priority |
|---|---|---|---|---|---|---|---|
| [Rank. Business] | [Industry] | [Address; physical/mailing; ~X miles estimated] | [Business website](https://example.com) | **Verified workflow:** [Observed process]. [Direct source](https://example.com/workflow). Checked [YYYY-MM-DD]. [Limitations, if any.] | **Inferred opportunity:** [Specific discovery topic or small pilot; existing systems retained where appropriate]. | [Published business email / phone / contact-page link]. [Public role and source, or “No decision-maker verified.”] | **[Priority]**, [total]/15 ([evidence]/[fit]/[contact]); [brief rationale]. |

### Verification notes and exclusions

- **[Business]:** [Material source conflict, inaccessible page, seasonal workflow, existing software, mailing-only address, or authority limitation and how it affects qualification].
- **Excluded — [Candidate]:** [Specific reason: outside radius, duplicate, closed, uncertain address, insufficient verification, or chain without local purchasing authority].
- **Not verified:** [Remaining limitations that could affect outreach or project feasibility].

### Strongest prospects and outreach drafts

Repeat this block for the top five qualifying businesses, preserving ranked order. Use only facts already cited in the report. Drafts remain unsent and should use a general business contact, not an emergency or client/patient intake channel.

#### [Rank]. [Business] — [Score]/15

**Why it qualifies:** [Verified workflow, evidence strength, service fit, and contact route]. [Source](https://example.com/workflow)

**Discovery question:** [One question that tests the inferred opportunity without assuming a problem].

**Draft subject:** [Short, specific subject]

Hello [business team / documented relevant role], [Accurate observation from the cited public source]. Would a brief conversation about [specific workflow] be useful? One possibility is [relevant capability and plausible benefit], while [preserving existing tools or staff review, where relevant].

---

## Fictional example output

**Illustration only.** The organization, contacts, coordinates, scores, and workflow below are invented. Reserved `example.com` links are placeholders, not evidence. This intentionally shows one lead and one draft; production reports follow the count rules above.

### Example City consulting leads

**Checked:** [Actual research date, timezone]. **Center:** illustrative coordinates 0.0000, 0.0000. **Radius:** 20 miles. **Qualified leads:** 1 fictional example. **Scope:** workflow automation consulting.

**Location basis:** Synthetic coordinates for demonstrating the calculation; no real location or accuracy claim.

Research and outreach drafts only; no outreach performed.

### Qualification and interpretation

In a real report, the cited website must establish the workflow, address, and contact information. The hypothetical workflow below supports a discovery topic; workload, budget, and unmet need are unknown.

### Ranked lead list

| Business | Industry | Location and distance | Website | Observed need and source | Proposed service | Public business contact | Priority |
|---|---|---|---|---|---|---|---|
| 1. **Example Service Co.** | Home services | [Verified street address]; ~3.5 miles in synthetic calculation | [Placeholder website](https://example.com) | **Illustrative workflow, not verified:** Estimate requests arrive by email; staff call to arrange visits. [Placeholder source](https://example.com/intake). Checked: [actual date required]. | **Inferred opportunity:** Explore structured intake, staff assignment, and appointment reminders alongside existing scheduling tools. | office@example.com (fictional); no decision-maker verified. | **Medium-high**, illustrative 13/15 (5/5/3): specific handoff, bounded fit, general office contact only. |

### Verification notes and exclusions

No real businesses were researched for this example. A live report must replace every placeholder, verify the radius and public contact, and document exclusions. The synthetic score is not a qualification of an actual business.

### Strongest prospect and outreach draft

#### 1. Example Service Co. — illustrative 13/15

**Why it qualifies in the example:** The hypothetical email-to-phone estimate flow suggests a bounded intake and scheduling discovery topic, with a general office contact route. Actual operational friction remains unknown.

**Discovery question:** How does your team currently track estimate requests between the inbox and appointment calendar?

**Draft subject:** Estimate request handoffs

Hello Example Service Co. team, your website describes estimate requests by email followed by a scheduling call. Would a brief conversation about those handoffs be useful? Structured request details and appointment reminders could be worth exploring alongside your office’s existing tools.
