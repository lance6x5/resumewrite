// Target role and keywords. You tell ResumeWrite the role you're aiming for and the skills it asks for. Each keyword is
// either "I have this" (confirmed true; added to your profile's skills and emphasised in tailoring where it fits),
// "Not yet" (kept as something to learn), or still open. The AI never gets a keyword you haven't confirmed.

/** Suggested skills for common role families. Starting points only: keep the ones that are true for you. */
export const ROLE_SKILLS = {
  "Data engineering": ["Python", "SQL", "Spark", "Kafka", "Airflow", "dbt", "Snowflake", "Data modeling", "Data quality", "AWS", "Docker", "CI/CD"],
  "Data analysis": ["SQL", "Python", "Excel", "Tableau", "Power BI", "Statistics", "A/B testing", "Dashboards", "Data visualization", "Stakeholder reporting"],
  "Software engineering": ["JavaScript", "TypeScript", "Python", "Java", "REST APIs", "Git", "Unit testing", "Docker", "Kubernetes", "AWS", "System design", "CI/CD"],
  "Product management": ["Roadmapping", "User research", "A/B testing", "Agile", "Jira", "SQL", "Stakeholder management", "Prioritization", "Analytics", "OKRs"],
  "Project management": ["Agile", "Scrum", "PMP", "Risk management", "Budgeting", "Stakeholder management", "Jira", "Microsoft Project", "Scheduling"],
  "Nursing": ["Patient assessment", "Medication administration", "EHR (Epic)", "Care planning", "BLS", "ACLS", "Infection control", "Patient education", "Triage", "HIPAA"],
  "Teaching": ["Lesson planning", "Classroom management", "Differentiated instruction", "Assessment", "Curriculum design", "Google Classroom", "IEP", "Parent communication"],
  "Marketing": ["SEO", "Google Analytics", "Content strategy", "Social media", "Email marketing", "Paid search", "CRM", "A/B testing", "Copywriting", "HubSpot"],
  "Finance & accounting": ["Financial modeling", "Excel", "Forecasting", "Budgeting", "GAAP", "Reconciliation", "SAP", "Variance analysis", "Audit", "QuickBooks"],
  "Sales & customer success": ["CRM", "Salesforce", "Pipeline management", "Negotiation", "Account management", "Forecasting", "Customer retention", "Onboarding"],
};

/** The closest role family for a job title, or "" if none matches (the user then picks one). */
export function familyFor(role) {
  const r = String(role || "").toLowerCase();
  const rules = [
    [/data (engineer|pipeline|platform)/, "Data engineering"],
    [/data (analy|scien|bi\b|intelligence)/, "Data analysis"],
    [/software|developer|programmer|full.?stack|backend|frontend/, "Software engineering"],
    [/product (manager|owner)/, "Product management"],
    [/project manager|scrum master|program manager/, "Project management"],
    [/nurs/, "Nursing"],
    [/teach|educator|instructor/, "Teaching"],
    [/market/, "Marketing"],
    [/financ|account(ant|ing)|controller|fp&a/, "Finance & accounting"],
    [/sales|account executive|customer success/, "Sales & customer success"],
  ];
  return rules.find(([re]) => re.test(r))?.[1] || "";
}

const norm = s => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
export const emptyTargets = () => ({ role: "", keywords: [] });

/** Adds a keyword (open) unless it's already there, ignoring capitals. Returns the same object. */
export function addKeyword(targets, term) {
  const t = String(term || "").trim().slice(0, 60);
  if (!t || targets.keywords.some(k => norm(k.term) === norm(t))) return targets;
  targets.keywords.push({ term: t, status: "open" });
  return targets;
}
export function setStatus(targets, term, status) {
  const k = targets.keywords.find(x => norm(x.term) === norm(term));
  if (k) k.status = status;
  return targets;
}
export function removeKeyword(targets, term) {
  targets.keywords = targets.keywords.filter(x => norm(x.term) !== norm(term));
  return targets;
}
/** Confirmed keywords: the ones the candidate says they have. Only these may be emphasised in tailoring. */
export const confirmed = targets => targets.keywords.filter(k => k.status === "have").map(k => k.term);
/** Suggestions for a family, minus anything already on the list. */
export const suggestionsFor = (family, targets) => (ROLE_SKILLS[family] || []).filter(s => !targets.keywords.some(k => norm(k.term) === norm(s)));
