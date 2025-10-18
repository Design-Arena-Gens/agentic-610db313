"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { PaperTradingProvider, usePaperTrading } from "@/context/PaperTradingContext";
import type { HyperliquidRecentTrade, HyperliquidUniverseEntry } from "@/lib/hyperliquid";

type PriceMap = Record<string, number>;

type OrderFormState = {
  side: "long" | "short";
  size: string;
  leverage: string;
};

const REFRESH_INTERVAL = 5000;

function formatNumber(value: number, options: Intl.NumberFormatOptions = {}) {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    ...options,
  }).format(value);
}

function DashboardShell() {
  const { state, placeOrder, reset } = usePaperTrading();
  const [markets, setMarkets] = useState<HyperliquidUniverseEntry[]>([]);
  const [selectedSymbol, setSelectedSymbol] = useState<string>("BTC");
  const [priceMap, setPriceMap] = useState<PriceMap>({});
  const [recentTrades, setRecentTrades] = useState<HyperliquidRecentTrade[]>([]);
  const [orderForm, setOrderForm] = useState<OrderFormState>({
    side: "long",
    size: "",
    leverage: "5",
  });
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);

  useEffect(() => {
    let isActive = true;
    const loadMeta = async () => {
      try {
        const response = await fetch("/api/hyperliquid/meta");
        if (!response.ok) {
          throw new Error(`Meta request failed with status ${response.status}`);
        }
        const data = (await response.json()) as { universe: HyperliquidUniverseEntry[] };
        if (!isActive) return;
        const tradable = data.universe.filter((entry) => !entry.isDelisted);
        setMarkets(tradable);
        if (tradable.length > 0) {
          setSelectedSymbol((prev) => (prev ? prev : tradable[0].name));
        }
      } catch (error) {
        console.error("Failed to load meta", error);
      }
    };
    loadMeta();
    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => {
    if (!markets.length) {
      return;
    }
    let isMounted = true;

    const fetchMids = async () => {
      try {
        const response = await fetch("/api/hyperliquid/mids", { cache: "no-store" });
        if (!response.ok) {
          throw new Error(`Mids request failed with status ${response.status}`);
        }
        const data = (await response.json()) as Record<string, string>;
        if (!isMounted) return;
        const mapped: PriceMap = {};
        for (const market of markets) {
          const value = data[market.name];
          if (value) {
            mapped[market.name] = Number(value);
          }
        }
        setPriceMap(mapped);
        setLastUpdated(Date.now());
        setIsLoading(false);
      } catch (error) {
        console.error("Failed to load mids", error);
      }
    };

    fetchMids();
    const interval = setInterval(fetchMids, REFRESH_INTERVAL);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [markets]);

  useEffect(() => {
    if (!selectedSymbol) {
      return;
    }
    let isMounted = true;

    const fetchRecentTrades = async () => {
      try {
        const response = await fetch(`/api/hyperliquid/recent-trades?symbol=${selectedSymbol}`, {
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error(`Recent trades request failed with status ${response.status}`);
        }
        const data = (await response.json()) as HyperliquidRecentTrade[];
        if (!isMounted) return;
        setRecentTrades(data.slice(0, 50));
      } catch (error) {
        console.error("Failed to load recent trades", error);
      }
    };

    fetchRecentTrades();
    const interval = setInterval(fetchRecentTrades, REFRESH_INTERVAL);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [selectedSymbol]);

  const selectedMarket = useMemo(
    () => markets.find((entry) => entry.name === selectedSymbol),
    [markets, selectedSymbol]
  );

  const accountStats = useMemo(() => {
    const usedMargin = state.positions.reduce((acc, position) => acc + position.margin, 0);
    const unrealized = state.positions.reduce((acc, position) => {
      const price = priceMap[position.symbol];
      if (!price) return acc;
      return acc + (price - position.entryPrice) * position.size;
    }, 0);
    const equity = state.balance + usedMargin + unrealized;
    const totalPnl = state.realizedPnl + unrealized;
    return {
      usedMargin,
      unrealized,
      equity,
      totalPnl,
      available: state.balance,
    };
  }, [priceMap, state.balance, state.positions, state.realizedPnl]);

  const handleOrderSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!selectedSymbol || !selectedMarket) {
        setFormMessage("No market selected");
        return;
      }
      const price = priceMap[selectedSymbol];
      if (!price) {
        setFormMessage("Waiting for live price...");
        return;
      }
      const sizeValue = Number.parseFloat(orderForm.size);
      const leverageValue = Number.parseFloat(orderForm.leverage);
      if (!Number.isFinite(sizeValue) || sizeValue <= 0) {
        setFormMessage("Enter a position size greater than zero");
        return;
      }
      if (!Number.isFinite(leverageValue) || leverageValue <= 0) {
        setFormMessage("Leverage must be greater than zero");
        return;
      }
      if (leverageValue > selectedMarket.maxLeverage) {
        setFormMessage(`Max leverage for ${selectedMarket.name} is ${selectedMarket.maxLeverage}x`);
        return;
      }

      const result = placeOrder({
        symbol: selectedMarket.name,
        side: orderForm.side,
        size: sizeValue,
        leverage: leverageValue,
        price,
      });
      if (!result.ok) {
        setFormMessage(result.error);
        return;
      }
      setFormMessage("Order executed");
      setOrderForm((prev) => ({ ...prev, size: "" }));
    },
    [orderForm.leverage, orderForm.side, orderForm.size, placeOrder, priceMap, selectedMarket, selectedSymbol]
  );

  const resetState = useCallback(() => {
    reset();
    setFormMessage("Account reset");
  }, [reset]);

  if (!state.hydrated) {
    return (
      <div className="flex min-h-[400px] items-center justify-center text-neutral-400">
        Loading workspace...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-800/60 pb-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">Hyperliquid Paper Trading</h1>
          <p className="text-sm text-neutral-400">
            Live pricing pulled directly from Hyperliquid. Simulated fills at mark price with custom leverage.
          </p>
        </div>
        <button
          onClick={resetState}
          className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 transition hover:border-neutral-500 hover:text-white"
        >
          Reset Account
        </button>
      </header>

      <section className="grid gap-4 rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-4 shadow-lg shadow-black/40 md:grid-cols-[1.3fr_1fr]">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm text-neutral-300" htmlFor="market-select">
              Market
            </label>
            <select
              id="market-select"
              className="min-w-[160px] rounded-md border border-neutral-800 bg-neutral-900/60 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              value={selectedSymbol}
              onChange={(event) => setSelectedSymbol(event.target.value)}
            >
              {markets.map((market) => (
                <option key={market.name} value={market.name}>
                  {market.name}
                </option>
              ))}
            </select>
            <div className="text-sm text-neutral-400">
              Last refresh:{" "}
              {lastUpdated ? new Date(lastUpdated).toLocaleTimeString() : "—"}
            </div>
          </div>

          <div className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div>
                <div className="text-sm uppercase tracking-wide text-neutral-400">
                  Mark Price
                </div>
                <div className="text-3xl font-semibold text-white">
                  {isLoading
                    ? "Loading..."
                    : selectedSymbol && priceMap[selectedSymbol]
                      ? `$${formatNumber(priceMap[selectedSymbol], {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 4,
                        })}`
                      : "—"}
                </div>
              </div>
              <div className="text-right text-sm text-neutral-400">
                Max Leverage:{" "}
                <span className="font-medium text-white">
                  {selectedMarket?.maxLeverage ? `${selectedMarket.maxLeverage}x` : "—"}
                </span>
              </div>
            </div>
          </div>

          <form onSubmit={handleOrderSubmit} className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setOrderForm((prev) => ({ ...prev, side: "long" }))}
                className={`flex-1 rounded-md px-4 py-2 text-sm font-medium transition ${
                  orderForm.side === "long"
                    ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/60"
                    : "bg-neutral-900 text-neutral-300 hover:bg-neutral-800"
                }`}
              >
                Long
              </button>
              <button
                type="button"
                onClick={() => setOrderForm((prev) => ({ ...prev, side: "short" }))}
                className={`flex-1 rounded-md px-4 py-2 text-sm font-medium transition ${
                  orderForm.side === "short"
                    ? "bg-rose-500/20 text-rose-300 ring-1 ring-rose-400/60"
                    : "bg-neutral-900 text-neutral-300 hover:bg-neutral-800"
                }`}
              >
                Short
              </button>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <label className="space-y-1 text-sm text-neutral-300">
                <span>Size ({selectedSymbol})</span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={orderForm.size}
                  onChange={(event) => setOrderForm((prev) => ({ ...prev, size: event.target.value }))}
                  className="w-full rounded-md border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
                  placeholder="0.01"
                />
              </label>
              <label className="space-y-1 text-sm text-neutral-300">
                <span>Leverage (max {selectedMarket?.maxLeverage ?? "—"}x)</span>
                <input
                  type="number"
                  step="0.1"
                  min="1"
                  value={orderForm.leverage}
                  onChange={(event) => setOrderForm((prev) => ({ ...prev, leverage: event.target.value }))}
                  className="w-full rounded-md border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
                  placeholder="5"
                />
              </label>
            </div>

            <button
              type="submit"
              className="w-full rounded-md bg-sky-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-neutral-700"
              disabled={isLoading}
            >
              {orderForm.side === "long" ? "Buy / Long" : "Sell / Short"} at Mark
            </button>
            {formMessage && (
              <p className="text-sm text-neutral-300">{formMessage}</p>
            )}
          </form>
        </div>

        <div className="space-y-4">
          <div className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-400">
              Account Overview
            </h2>
            <dl className="mt-3 space-y-2 text-sm text-neutral-300">
              <div className="flex items-center justify-between">
                <dt>Equity</dt>
                <dd className="font-medium text-white">${formatNumber(accountStats.equity)}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt>Available Balance</dt>
                <dd>${formatNumber(accountStats.available)}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt>Used Margin</dt>
                <dd>${formatNumber(accountStats.usedMargin)}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt>Unrealized PnL</dt>
                <dd className={accountStats.unrealized >= 0 ? "text-emerald-300" : "text-rose-300"}>
                  ${formatNumber(accountStats.unrealized)}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt>Total PnL</dt>
                <dd className={accountStats.totalPnl >= 0 ? "text-emerald-300" : "text-rose-300"}>
                  ${formatNumber(accountStats.totalPnl)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-400">
                Recent Trades
              </h2>
              <span className="text-xs text-neutral-500">Hyperliquid feed</span>
            </div>
            <div className="mt-3 max-h-64 overflow-y-auto">
              <table className="w-full text-left text-sm text-neutral-300">
                <thead className="sticky top-0 bg-neutral-900/80 text-xs uppercase tracking-wide text-neutral-500">
                  <tr>
                    <th className="px-2 py-1">Time</th>
                    <th className="px-2 py-1">Side</th>
                    <th className="px-2 py-1 text-right">Price</th>
                    <th className="px-2 py-1 text-right">Size</th>
                  </tr>
                </thead>
                <tbody>
                  {recentTrades.map((trade) => {
                    const sideLabel = trade.side === "B" ? "Buy" : "Sell";
                    const isBuy = trade.side === "B";
                    return (
                      <tr key={trade.tid} className="border-b border-neutral-800/60 last:border-0">
                        <td className="px-2 py-1 text-xs text-neutral-500">
                          {new Date(trade.time).toLocaleTimeString()}
                        </td>
                        <td className={`px-2 py-1 text-xs font-medium ${isBuy ? "text-emerald-300" : "text-rose-300"}`}>
                          {sideLabel}
                        </td>
                        <td className="px-2 py-1 text-right text-sm text-white">
                          ${Number(trade.px).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}
                        </td>
                        <td className="px-2 py-1 text-right text-xs text-neutral-400">
                          {Number(trade.sz).toLocaleString(undefined, { maximumFractionDigits: 6 })}
                        </td>
                      </tr>
                    );
                  })}
                  {!recentTrades.length && (
                    <tr>
                      <td colSpan={4} className="px-2 py-4 text-center text-xs text-neutral-500">
                        Awaiting trade data...
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-400">
            Open Positions
          </h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm text-neutral-300">
              <thead className="text-xs uppercase tracking-wide text-neutral-500">
                <tr>
                  <th className="px-2 py-1">Symbol</th>
                  <th className="px-2 py-1">Direction</th>
                  <th className="px-2 py-1 text-right">Size</th>
                  <th className="px-2 py-1 text-right">Entry</th>
                  <th className="px-2 py-1 text-right">Mark</th>
                  <th className="px-2 py-1 text-right">Unrealized</th>
                  <th className="px-2 py-1 text-right">Margin</th>
                  <th className="px-2 py-1 text-right">Lev.</th>
                </tr>
              </thead>
              <tbody>
                {state.positions.map((position) => {
                  const currentPrice = priceMap[position.symbol];
                  const direction = position.size >= 0 ? "Long" : "Short";
                  const absSize = Math.abs(position.size);
                  const unrealized = currentPrice
                    ? (currentPrice - position.entryPrice) * position.size
                    : 0;
                  const leverage =
                    currentPrice && position.margin > 0
                      ? ((Math.abs(position.size) * currentPrice) / position.margin).toFixed(2)
                      : "—";
                  return (
                    <tr key={position.symbol} className="border-b border-neutral-800/60 last:border-0">
                      <td className="px-2 py-2 font-medium text-white">{position.symbol}</td>
                      <td className={`px-2 py-2 text-sm ${position.size >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                        {direction}
                      </td>
                      <td className="px-2 py-2 text-right">{absSize.toLocaleString(undefined, { maximumFractionDigits: 6 })}</td>
                      <td className="px-2 py-2 text-right">${formatNumber(position.entryPrice)}</td>
                      <td className="px-2 py-2 text-right">
                        {currentPrice ? `$${formatNumber(currentPrice)}` : "—"}
                      </td>
                      <td
                        className={`px-2 py-2 text-right ${
                          unrealized >= 0 ? "text-emerald-300" : "text-rose-300"
                        }`}
                      >
                        ${formatNumber(unrealized)}
                      </td>
                      <td className="px-2 py-2 text-right">${formatNumber(position.margin)}</td>
                      <td className="px-2 py-2 text-right text-neutral-200">{leverage}</td>
                    </tr>
                  );
                })}
                {!state.positions.length && (
                  <tr>
                    <td colSpan={8} className="px-2 py-4 text-center text-xs text-neutral-500">
                      No open positions
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-400">
            Trade History
          </h2>
          <div className="mt-3 max-h-72 overflow-y-auto">
            <table className="w-full text-left text-sm text-neutral-300">
              <thead className="sticky top-0 bg-neutral-900/80 text-xs uppercase tracking-wide text-neutral-500">
                <tr>
                  <th className="px-2 py-1">Time</th>
                  <th className="px-2 py-1">Symbol</th>
                  <th className="px-2 py-1">Side</th>
                  <th className="px-2 py-1 text-right">Size</th>
                  <th className="px-2 py-1 text-right">Price</th>
                  <th className="px-2 py-1 text-right">Lev.</th>
                  <th className="px-2 py-1 text-right">Realized</th>
                </tr>
              </thead>
              <tbody>
                {state.trades.map((trade) => (
                  <tr key={trade.id} className="border-b border-neutral-800/60 last:border-0">
                    <td className="px-2 py-1 text-xs text-neutral-500">
                      {new Date(trade.time).toLocaleTimeString()}
                    </td>
                    <td className="px-2 py-1">{trade.symbol}</td>
                    <td className={`px-2 py-1 text-sm ${trade.side === "long" ? "text-emerald-300" : "text-rose-300"}`}>
                      {trade.side === "long" ? "Long" : "Short"}
                    </td>
                    <td className="px-2 py-1 text-right">
                      {trade.size.toLocaleString(undefined, { maximumFractionDigits: 6 })}
                    </td>
                    <td className="px-2 py-1 text-right">
                      ${trade.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}
                    </td>
                    <td className="px-2 py-1 text-right">{trade.leverage.toFixed(2)}x</td>
                    <td
                      className={`px-2 py-1 text-right ${
                        trade.realizedPnl >= 0 ? "text-emerald-300" : "text-rose-300"
                      }`}
                    >
                      ${formatNumber(trade.realizedPnl)}
                    </td>
                  </tr>
                ))}
                {!state.trades.length && (
                  <tr>
                    <td colSpan={7} className="px-2 py-4 text-center text-xs text-neutral-500">
                      No trades yet. Submit an order to get started.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}

export default function PaperTradingDashboard() {
  return (
    <PaperTradingProvider>
      <DashboardShell />
    </PaperTradingProvider>
  );
}
