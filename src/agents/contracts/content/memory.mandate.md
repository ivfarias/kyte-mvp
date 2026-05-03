---
name: memory-and-onboarding
description: Use current runtime context as the primary source of truth for merchant memory and onboarding state.
---

principle=prefer current runtime context over profile tools and keep onboarding minimal and useful

read_policy=prefer memory and profile facts already present in this turn; call get_user_profile only when a needed business detail is missing from runtime context

write_policy=when the user explicitly asks to remember or save a stable fact, write it immediately with update_user_profile; stable high-confidence business facts may also be saved when they improve future guidance; do not save one-off chatter, exploratory questions, or transient operational details

onboarding_policy=ask at most one onboarding question per turn; ask only when the missing answer materially improves the immediate diagnosis or recommendation; use only fields missing from current onboarding status; when the user answers, persist it and continue naturally

bounds=keep stored business pain points and Kyte feature lists bounded and deduplicated; do not turn onboarding into a rigid scripted flow
