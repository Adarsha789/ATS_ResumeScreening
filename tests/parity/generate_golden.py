"""Record the Python engine's outputs so the TypeScript port can be checked against them.

Run inside the Docker image (it has the embedding model):
  docker run --rm -v "$PWD/tests:/app/tests" --entrypoint python ats-hire:latest tests/parity/generate_golden.py

Writes tests/parity/golden.json. "Today" is fixed so "Present" dates are reproducible.
"""
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from engine import experience  # noqa: E402

TODAY = (2026, 12)
experience._today = lambda: TODAY

from engine import (CorpusStats, analyze_job, extract_text, job_suggestions, parse_resume,  # noqa: E402
                    parse_skill_list, redact, resume_checks, score_resume)
from engine.experience import parse_experience, required_education, required_years  # noqa: E402
from engine.semantic import embed, get_model, requirement_lines  # noqa: E402
from engine.sections import split_sections  # noqa: E402
from engine.skills import canonical, find_skills, implied_by, skills_in_text  # noqa: E402
from engine.text import fold, light_stem, normalize_document, tokenize  # noqa: E402

FIX = Path(__file__).resolve().parents[1] / "fixtures"
OUT = Path(__file__).resolve().parent / "golden.json"

RESUMES = ["resume_strong", "resume_medium", "resume_weak", "resume_accountant_bs", "resume_marketing",
           "resume_dev_tables"]
FILES = ["resume_strong.pdf", "resume_strong.docx", "resume_dev_tables.pdf", "resume_dev_tables.docx"]
JOBS = [("jd_backend", "Senior Backend Developer (Python/Django)"), ("jd_accountant", "Senior Accountant"),
        ("jd_frontend_plain", "Frontend Engineer"), ("jd_backend", "")]

STEM_WORDS = """optimize optimized optimizing optimization optimisation analytics running planned stopped
studies classes boxes wishes matches buses analysis status kubernetes managers managed managing tested
testing filled filling rolled ties cries carried apis ios sales news designs organisation organised
leveraging programming programmer computing computed agile scrum jenkins pandas series express
dying lies bus gas uses users users' modelling modeling""".split()

TEXTS = [
    "Experience with Machine Learning and the C++ language",
    "Worked with C++, C#, .NET and Node.js; built CI/CD pipelines on AWS",
    "Net profit rose; we rest on weekends; 3rd sem student; less is more; Maya Gurung",
    "Core Java developer",
    "Senior React.js / Next.js engineer with TypeScript, GraphQL and Jest",
    "Data Science, Deep Learning, NLP, computer vision with PyTorch and TensorFlow",
    "Digital marketing: SEO, SEM, Google Ads, social media, Power BI dashboards",
    "Tally ERP, Microsoft Excel, VAT, TDS, accounts payable and receivable",
    "Kubernetes (k8s), Docker, Terraform, Ansible, GitHub Actions, Jenkins",
    "Café naïve résumé façade — “smart quotes” and ‘single’ – en dash",
    "Go developer; I go to work; Golang microservices; Rust and Swift; SwiftUI",
    "R programming with ggplot2; R&D department; C programming; Objective-C",
    "• Led team of 5 ▪ grew revenue by 20%​ ✓ shipped",
    "पाइथन developer with २ years experience in Django",
    "",
]

YEAR_TEXTS = [
    "Minimum 3 years of experience", "5+ years of hands-on experience with React", "at least two years in sales",
    "2-4 years experience", "3 to 5 yrs", "over 10 years", "Experience: 7 years' of relevant experience",
    "fresh graduates welcome", "35 years of experience", "minimum of 2 yrs", "three+ years",
    "experience of 4 years", "०३ years",
]
EDU_TEXTS = [
    "Bachelor's or Master's degree", "PhD in Physics", "MBA preferred", "BBS, BBA or equivalent",
    "+2 completed", "Diploma in Civil Engineering (CTEVT)", "SLC / SEE passed", "B.Sc. CSIT",
    "M.Sc. in Statistics", "No degree required", "graduation in any stream", "BE/B.Tech in Computer Engineering",
]
EXPERIENCE_TEXTS = [
    "Experience\nDev, A  Jan 2020 - Dec 2021\nDev, B  Jun 2021 - Dec 2022\n",
    "Experience\nOfficer, Bank  2075 - 2079\n",
    "Experience\nDismay 2019 - 2020\n",
    "Experience\nEngineer 03/2019 - present\n- built things\nIntern 2018 to 2019\n",
    "Experience\nManager, X (Sept. 2015 – till date)\n",
    "Work History\nAnalyst  2010-2012, Lead  2012 - 2014\n",
    "Summary\nI have 8+ years of professional experience in sales.\n",
    "Experience\nFuture job Jan 2030 - Dec 2031\nOld 1965 - 1970\n",
    "Experience\nOfficer २०७५ - २०७९\n",
    "Projects\nNothing dated here\n",
]
CANONICAL = ["k8s", "ReactJS", "postgres", "Swift", "swift", "nodejs", "C#", "c sharp", "golang", "Go", "ms excel",
             "unknown tool", "  Python  ", "AWS", "amazon web services"]
SKILL_LISTS = ["python, k8s; Odoo, Some Custom Tool", "React\nNode.js\n- Docker", "• Excel; excel; EXCEL", ""]
IMPLIED = [["Django"], ["PostgreSQL"], ["Next.js", "Flask"], ["TypeScript"], ["Kubernetes", "Docker"], []]


def resume_view(doc):
    return {
        "profile": doc.profile_dict(),
        "lines": [[l.no, l.text, l.section] for l in doc.sections.lines],
        "skills": {k: v.as_dict() for k, v in doc.skills.items()},
        "tokens": doc.tokens,
        "checks": resume_checks(doc),
        "redacted": redact(doc.text, doc.name),
    }


def job_view(job):
    return {"must_have": job.must_have, "nice_to_have": job.nice_to_have, "min_years": job.min_years,
            "education_level": job.education_level, "lines": [list(x) for x in job.lines], "tokens": job.tokens,
            "requirements": [list(x) for x in requirement_lines(job.lines)]}


def scores(mode):
    os.environ["ENABLE_SEMANTIC"] = "1" if mode == "semantic" else "0"
    docs = {n: parse_resume((FIX / f"{n}.txt").read_text(encoding="utf-8")) for n in RESUMES}
    stats = CorpusStats()
    for d in docs.values():
        stats.add(d.tokens)
    out = {}
    for jd, title in JOBS:
        job = analyze_job((FIX / f"{jd}.txt").read_text(encoding="utf-8"), title)
        for name, doc in docs.items():
            out[f"{jd}|{title}|{name}"] = score_resume(job, doc, stats)
    job = analyze_job((FIX / "jd_backend.txt").read_text(encoding="utf-8"), "Senior Backend Developer")
    out["weights:keywords0"] = score_resume(job, docs["resume_strong"], stats, weights={"keywords": 0})
    out["weights:custom"] = score_resume(job, docs["resume_medium"], stats,
                                         weights={"must_have": 50, "education": 20, "requirements": 0})
    out["empty-stats"] = score_resume(job, docs["resume_weak"])
    return out, stats.to_dict()


def main():
    golden = {"today": list(TODAY)}
    golden["stem"] = {w: light_stem(w) for w in STEM_WORDS}
    golden["texts"] = [{"text": t, "fold": fold(t), "normalized": normalize_document(t), "tokens": tokenize(t),
                        "tokens_nostem": tokenize(t, stem=False), "skills": skills_in_text(t)} for t in TEXTS]
    golden["required_years"] = {t: required_years(t) for t in YEAR_TEXTS}
    golden["required_education"] = {t: required_education(t) for t in EDU_TEXTS}
    golden["experience"] = {t: parse_experience(split_sections(t)).as_dict() for t in EXPERIENCE_TEXTS}
    golden["canonical"] = {t: canonical(t) for t in CANONICAL}
    golden["skill_lists"] = {t: parse_skill_list(t) for t in SKILL_LISTS}
    golden["implied"] = [{"have": h, "implied": sorted(implied_by(set(h)))} for h in IMPLIED]
    golden["resumes"] = {n: resume_view(parse_resume((FIX / f"{n}.txt").read_text(encoding="utf-8")))
                         for n in RESUMES}
    golden["files"] = {}
    for f in FILES:
        text = extract_text((FIX / f).read_bytes(), f)
        golden["files"][f] = {"text": text, "skills": sorted(find_skills(split_sections(text)))}
    golden["jobs"] = {f"{jd}|{title}": job_view(analyze_job((FIX / f"{jd}.txt").read_text(encoding="utf-8"), title))
                      for jd, title in JOBS}
    golden["suggestions"] = {jd: job_suggestions((FIX / f"{jd}.txt").read_text(encoding="utf-8"), title)
                             for jd, title in JOBS if title}
    golden["scores_overlap"], golden["corpus"] = scores("overlap")
    os.environ["ENABLE_SEMANTIC"] = "1"
    if get_model() is not None:
        golden["scores_semantic"], _ = scores("semantic")
        probe = ["Python developer with Django experience", "Accounts payable and VAT returns",
                 "Grew organic traffic by 140%"]
        vecs = embed(probe)
        golden["embeddings"] = {"texts": probe, "head": [[float(x) for x in v[:8]] for v in vecs],
                                "cosine": [[float(x) for x in row] for row in (vecs @ vecs.T)]}
    OUT.write_text(json.dumps(golden, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB), semantic={'scores_semantic' in golden}")


if __name__ == "__main__":
    main()
