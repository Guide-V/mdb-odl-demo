// The two stand-in legacy apps. Lift-only reads the FTP file. From phase 1 the
// billing report uses the SQL Interface. Phase 2's case tool calls the API.

const LEGACY_PERSONA = "CA00000020";

function legacyText(id, text) {
  const node = document.getElementById(id);
  if (node && node.textContent !== text) node.textContent = text;
}

function currentPhase() {
  return document.querySelector("[data-phase][aria-pressed='true']")?.dataset.phase || "live";
}

async function refreshLegacy() {
  const panel = document.getElementById("panel-arch");
  if (!panel || panel.hidden) return;
  try {
    const billing = await fetch("/api/legacy/billing");
    if (billing.ok) {
      const body = await billing.json();
      const age = body.age ? `Data age ${body.age}` : "";
      const timing = body.ms != null ? `${body.ms} ms` : "";
      legacyText("legacy-billing-via", [body.via, age, timing].filter(Boolean).join(" · "));
      legacyText("legacy-billing-body", body.name ? `${body.name} · ${body.product || body.status || body.accountId}` : "");
    }
  } catch {
    // The next poll tries again.
  }
  const phase = currentPhase();
  if (phase !== "2" && phase !== "live") {
    legacyText("legacy-case-via", "The versioned Customer 360 API arrives in phase 2.");
    legacyText("legacy-case-body", "");
    return;
  }
  try {
    const response = await fetch(`/api/v1/customers/${LEGACY_PERSONA}`, { headers: { "x-api-key": "odl-demo" } });
    if (!response.ok) {
      legacyText("legacy-case-via", "The API refused the call.");
      return;
    }
    const body = await response.json();
    legacyText("legacy-case-via", `GET /api/v1/customers · ${body.ms} ms`);
    legacyText("legacy-case-body", `${body.name} · ${body.accountId}`);
  } catch {
    // The next poll tries again.
  }
}

document.getElementById("tab-arch")?.addEventListener("click", () => setTimeout(refreshLegacy, 300));
document.querySelectorAll("[data-phase]").forEach((button) => {
  button.addEventListener("click", () => setTimeout(refreshLegacy, 400));
});
setInterval(refreshLegacy, 5000);
