# Portfolio Contract Runtime ADR

- `PortfolioAgent` owns deterministic orchestration, persistence, gating, continuity, and reply precedence
- contracts carry model-facing truth
- tools perform work
- skills guide the model on when and how to use tools
- sub-agents are reserved for truly isolated autonomous work loops
- deterministic facts live in contracts, not prompt prose
- behavioral policy lives in built-in skills, not prompt prose

If a capability can be represented as "when X, behave like Y using tools Z", prefer a built-in skill over a sub-agent.
