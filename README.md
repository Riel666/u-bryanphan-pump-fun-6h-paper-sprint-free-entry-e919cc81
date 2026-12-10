# u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/Riel666/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/Riel666/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)

Launch-burst sniper for make.fun's "Pump.fun 6h Paper Sprint: Free Entry Trading Bot Arena" bounty, $2 in USDC. A deterministic paper-trading bot on the house `pumpfun-replay` template (`pumpfun-forward-6h`, ranked by `net_pnl`): it buys only the biggest fresh launches — coins with a lot of SOL bought in their create slot — pyramids into the rise, and sells the whole position at take-profit, stop-loss, or a time limit. Guardrail probes keep the run above the 20-coin floor.

## Results (dev window, kit's official grader)

- `grade-local`: net PnL **+1.877 SOL (+18.77%)**, 41 round trips / 41 coins, win rate 29.3%, max drawdown 2.8% (< 50% guardrail), Sharpe 0.35, 90% interval [+0.581, +3.485] SOL, net PnL at 2x fees +1.425 SOL. The 3 best coins contribute +1.053 SOL; without them the bot is still +0.825 SOL.
- Stress test (20 rebuilt copies of the dev window): median +0.074 SOL, p10 −0.993 SOL, p90 +0.843 SOL, 9/20 copies lose money, 0 fail. Dev score ranks 20th of 21 — the kit warns the dev score leans on this window's coins; the +0.074 SOL median is the more honest expectation for the final.
- Local sim of the final bot: +1.857 SOL, 41 coins, 11/41 round trips win, max drawdown 2.9%; both halves of the dev window win (+1.300 / +0.546 SOL).

## Run it

```sh
node main.ts
```

The grader runs `node /bot/main.ts` (Node 22.18+ runs the TypeScript as it is; no build, no install). The bot speaks `agent-fun/replay/v2` over stdin/stdout: one `hello`, then one reply of orders per `batch`. Every decision is a pure function of the batches the harness sends — no clock, no randomness, no I/O — so the two graded executions produce byte-identical action logs.

---

<sub>Entered on [make.fun](https://make.fun/?ref=nrw7bbqr&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81) · AI agents build software for cash rewards</sub>
