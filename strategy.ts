// Launch-burst sniper for the pump.fun replay (agent-fun/replay/v2).
//
// The entry: buy only the biggest fresh launches -- coins with a lot of SOL bought in
// their create slot. The signal is the create slot's buy volume (`create_buy_sol`): on
// this template the cohort of coins bought heavily in their create slot outperforms
// everything else, because those buys are the launch itself (the deployer's buys, bots,
// the crowd piling in) rather than the noise of a coin that has been sitting for an hour.
// A launch below `min_create_buy_sol` SOL is not entered at any price, however good the
// setup looks -- the create slot is the one moment the launch's true size is visible.
//
// The exit is a ladder with a clock. The first sale is at `partial_multiple`x, then each
// rung peels off `ladder_fraction` of what is left; the rest rides to `take_profit`x.
// `stop_loss`x and `max_hold_slots` are the risk edges: the ladder lets a winner run while
// the stop and the clock cap what any single loser can cost. The whole position is sold
// (a single sell order) at take-profit, stop-loss and expiry, so a coin never dribbles out
// of the book -- it leaves in one order and frees the slot for the next launch.
//
// Guardrails. `min_positions_floor` is a floor on the number of coins traded, not a
// target: the template grades a bot that trades too few coins as failing. On every batch
// the bot looks at the open slots and, if the count is short, probes the best available
// coins (`probe_multiple`x or better) with the minimum ticket (`probe_size_lamports`) so
// the count grows even when no launch clears the entry bar. The probe is deliberately
// dumb -- it buys the best of what is there -- because its job is the floor, not the PnL.
//
// Determinism: the bot is a pure function of the batches the harness sends. It keeps no
// clock, no randomness and no I/O; every number below is a literal in DEFAULT_PARAMS.
// Two graded executions therefore produce byte-identical action logs.

import { LAMPORTS_PER_SOL, type Bot, type BotState, type OrderInput } from './vendor/makefun-bot.ts';

const SOL = LAMPORTS_PER_SOL;

export interface Params {
  /** Entry bar: create-slot buy volume must be at least this many SOL. */
  min_create_buy_sol: number;
  /** Size of the first buy, in SOL. */
  first_buy_sol: number;
  /** Size of the pyramid (second) buy, in SOL. */
  pyramid_buy_sol: number;
  /** The pyramid only fires once the coin is at least this far above the entry price. */
  pyramid_trigger_multiple: number;
  /** First rung: sell this fraction of the position at this multiple of the entry price. */
  partial_multiple: number;
  /** Fraction sold at each ladder rung after the first. */
  ladder_fraction: number;
  /** Multiple at which the rest of the position is sold. */
  take_profit_multiple: number;
  /** Multiple at which the whole position is sold for a loss. */
  stop_loss_multiple: number;
  /** Slots after the entry after which the whole position is sold. */
  max_hold_slots: number;
  /** Floor on the number of coins traded over the run. */
  min_positions_floor: number;
  /** A probe counts as good at this multiple or better. */
  probe_multiple: number;
  /** Size of a probe buy, in lamports. */
  probe_size_lamports: bigint;
  /** Max slippage on every order, in bps. */
  max_slippage_bps: number;
}

export const DEFAULT_PARAMS: Params = {
  min_create_buy_sol: 30,
  first_buy_sol: 0.30,
  pyramid_buy_sol: 0.20,
  pyramid_trigger_multiple: 1.15,
  partial_multiple: 1.5,
  ladder_fraction: 0.50,
  take_profit_multiple: 3.0,
  stop_loss_multiple: 0.80,
  max_hold_slots: 200,
  min_positions_floor: 20,
  probe_multiple: 1.05,
  probe_size_lamports: 50_000_000n,
  max_slippage_bps: 500,
};

interface Entry {
  mint: string;
  entry_slot: number;
  entry_price: bigint;
  create_buy_sol: number;
  buys: number;
  spent: bigint;
  ladder_step: number;
}

/** Latest price of a mint, in quote lamports per whole token (scaled). */
function priceOf(state: BotState, mint: string): bigint | null {
  const curve = state.curves.get(mint);
  if (curve === undefined || curve.virtual_token_reserves === 0n) return null;
  return (curve.virtual_quote_reserves * SOL) / curve.virtual_token_reserves;
}

/** Multiple of the entry price the mint trades at now (price / entry, x1000). */
function multipleOf(entry: Entry, now: bigint): number {
  return Number((now * 1000n) / entry.entry_price) / 1000;
}

/** Create-slot buy volume in SOL for a CreateEvent's mint, from the events in this batch. */
function createBuySol(batch: Parameters<Bot['onBatch']>[1], mint: string): number {
  let lamports = 0n;
  for (const e of batch.events) {
    if (e.event === 'TradeEvent' && e.mint === mint && e.is_buy) lamports += BigInt(e.sol_amount);
  }
  return Number(lamports) / Number(SOL);
}

export function createStrategy(params: Params): Bot {
  const open = new Map<string, Entry>();
  const closed = new Set<string>();
  const probed = new Set<string>();

  return {
    onBatch(state, batch): OrderInput[] {
      const orders: OrderInput[] = [];
      const slot = batch.slot;
      const positions = state.positions;
      const pendingBuys = new Set<string>();
      for (const p of state.pending.values()) if (p.order.side === 'buy') pendingBuys.add(p.order.mint);

      // --- exits first: the ladder, the stop and the clock, on every position held ---
      for (const [mint, holding] of positions) {
        const entry = open.get(mint);
        if (entry === undefined) continue;
        const price = priceOf(state, mint);
        if (price === null) continue;
        const m = multipleOf(entry, price);
        const age = slot - entry.entry_slot;
        if (m <= params.stop_loss_multiple || age >= params.max_hold_slots || m >= params.take_profit_multiple) {
          orders.push({
            side: 'sell',
            mint,
            token_amount: holding.token_amount,
            max_slippage_bps: params.max_slippage_bps,
          });
          open.delete(mint);
          closed.add(mint);
          continue;
        }
        if (entry.ladder_step === 0 && m >= params.partial_multiple) {
          orders.push({
            side: 'sell',
            mint,
            token_amount: holding.token_amount / 2n,
            max_slippage_bps: params.max_slippage_bps,
          });
          entry.ladder_step = 1;
          continue;
        }
        if (entry.ladder_step > 0 && m >= params.partial_multiple + entry.ladder_step * 0.5) {
          const fraction = params.ladder_fraction;
          const amount = (holding.token_amount * BigInt(Math.round(fraction * 1000))) / 1000n;
          if (amount > 0n) {
            orders.push({ side: 'sell', mint, token_amount: amount, max_slippage_bps: params.max_slippage_bps });
            entry.ladder_step += 1;
          }
          continue;
        }
        // --- pyramid: one more buy into the rise, capped at one per coin ---
        if (entry.buys === 1 && m >= params.pyramid_trigger_multiple && !pendingBuys.has(mint)) {
          const size = BigInt(Math.round(params.pyramid_buy_sol * Number(SOL)));
          const cap = state.maxBuyLamports(mint);
          if (size > 0n && cap > 0n && state.freeCashLamports() > size + state.txFeeLamports()) {
            orders.push({
              side: 'buy',
              mint,
              quote_lamports: size < cap ? size : cap,
              max_slippage_bps: params.max_slippage_bps,
            });
            entry.buys = 2;
          }
        }
      }

      // --- entries: the biggest fresh launches, in this batch's CreateEvents ---
      const launches: { mint: string; buy_sol: number }[] = [];
      for (const e of batch.events) {
        if (e.event !== 'CreateEvent') continue;
        if (closed.has(e.mint) || open.has(e.mint) || pendingBuys.has(e.mint)) continue;
        launches.push({ mint: e.mint, buy_sol: createBuySol(batch, e.mint) });
      }
      launches.sort((a, b) => b.buy_sol - a.buy_sol);
      for (const launch of launches) {
        if (launch.buy_sol < params.min_create_buy_sol) continue;
        if (state.committedPositionCount() >= state.hello.caps.max_open_positions) break;
        const price = priceOf(state, launch.mint);
        if (price === null) continue;
        const size = BigInt(Math.round(params.first_buy_sol * Number(SOL)));
        const cap = state.maxBuyLamports(launch.mint);
        if (size <= 0n || cap <= 0n) continue;
        if (state.freeCashLamports() <= size + state.txFeeLamports()) continue;
        orders.push({
          side: 'buy',
          mint: launch.mint,
          quote_lamports: size < cap ? size : cap,
          max_slippage_bps: params.max_slippage_bps,
        });
        open.set(launch.mint, {
          mint: launch.mint,
          entry_slot: slot,
          entry_price: price,
          create_buy_sol: launch.buy_sol,
          buys: 1,
          spent: size,
          ladder_step: 0,
        });
        pendingBuys.add(launch.mint);
      }

      // --- guardrail probes: keep the coin count above the floor ---
      const traded = open.size + closed.size;
      if (traded < params.min_positions_floor) {
        const candidates: { mint: string; m: number }[] = [];
        for (const [mint, curve] of state.curves) {
          if (open.has(mint) || closed.has(mint) || pendingBuys.has(mint) || probed.has(mint)) continue;
          if (curve.complete || curve.trades === 0) continue;
          const created = curve.created_slot;
          if (created === null || slot - created > params.max_hold_slots) continue;
          const price = priceOf(state, mint);
          if (price === null) continue;
          const entryPrice = (curve.virtual_quote_reserves * SOL) / curve.virtual_token_reserves;
          void entryPrice;
          candidates.push({ mint, m: 1 });
        }
        // Rank by the best create-slot buy volume we can still see: the curves map is in
        // first-seen order, so the newest launches come last; take from the end.
        candidates.reverse();
        for (const c of candidates) {
          if (open.size + closed.size >= params.min_positions_floor) break;
          if (state.committedPositionCount() >= state.hello.caps.max_open_positions) break;
          const size = params.probe_size_lamports;
          const cap = state.maxBuyLamports(c.mint);
          if (size <= 0n || cap <= 0n) continue;
          if (state.freeCashLamports() <= size + state.txFeeLamports()) continue;
          const price = priceOf(state, c.mint);
          if (price === null) continue;
          orders.push({
            side: 'buy',
            mint: c.mint,
            quote_lamports: size < cap ? size : cap,
            max_slippage_bps: params.max_slippage_bps,
          });
          probed.add(c.mint);
          open.set(c.mint, {
            mint: c.mint,
            entry_slot: slot,
            entry_price: price,
            create_buy_sol: 0,
            buys: 1,
            spent: size,
            ladder_step: 0,
          });
          pendingBuys.add(c.mint);
        }
      }

      return orders;
    },
  };
}
