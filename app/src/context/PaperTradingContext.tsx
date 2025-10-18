"use client";

import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useReducer } from "react";

type Side = "long" | "short";

export type PaperOrder = {
  symbol: string;
  side: Side;
  size: number;
  leverage: number;
  price: number;
};

export type PaperTrade = {
  id: string;
  time: string;
  symbol: string;
  side: Side;
  size: number;
  price: number;
  leverage: number;
  realizedPnl: number;
};

export type PaperPosition = {
  symbol: string;
  size: number;
  entryPrice: number;
  margin: number;
};

type PaperTradingState = {
  initialBalance: number;
  balance: number;
  realizedPnl: number;
  positions: PaperPosition[];
  trades: PaperTrade[];
  hydrated: boolean;
};

type PlaceOrderResult =
  | { ok: true }
  | { ok: false; error: string };

type PaperTradingContextShape = {
  state: PaperTradingState;
  placeOrder: (order: PaperOrder) => PlaceOrderResult;
  reset: () => void;
};

const STORAGE_KEY = "hyperliquid-paper-trading-state-v1";
const INITIAL_BALANCE = 10000;

const DEFAULT_STATE: PaperTradingState = {
  initialBalance: INITIAL_BALANCE,
  balance: INITIAL_BALANCE,
  realizedPnl: 0,
  positions: [],
  trades: [],
  hydrated: false,
};

type Action =
  | { type: "hydrate"; payload: PaperTradingState }
  | { type: "placeOrder"; payload: { order: PaperOrder; id: string; time: string; realizedPnl: number; newState: PaperTradingState } }
  | { type: "reset" };

const PaperTradingContext = createContext<PaperTradingContextShape | undefined>(undefined);

function reducer(state: PaperTradingState, action: Action): PaperTradingState {
  switch (action.type) {
    case "hydrate": {
      return { ...action.payload, hydrated: true };
    }
    case "placeOrder": {
      return { ...action.payload.newState, hydrated: true };
    }
    case "reset": {
      return { ...DEFAULT_STATE, hydrated: true };
    }
    default:
      return state;
  }
}

function cloneState(state: PaperTradingState): PaperTradingState {
  return {
    ...state,
    positions: state.positions.map((position) => ({ ...position })),
    trades: state.trades.map((trade) => ({ ...trade })),
  };
}

function applyOrder(prevState: PaperTradingState, order: PaperOrder, tradeId: string, tradeTime: string) {
  const state = cloneState(prevState);
  const { symbol, side, size, leverage, price } = order;
  const signedSize = side === "long" ? size : -size;
  const notional = size * price;
  const marginRequired = notional / leverage;

  const positions = state.positions;
  const position = positions.find((p) => p.symbol === symbol);

  if (!position) {
    if (state.balance < marginRequired) {
      return { ok: false as const, error: "Insufficient free balance for margin" };
    }
    positions.push({
      symbol,
      size: signedSize,
      entryPrice: price,
      margin: marginRequired,
    });
    state.balance -= marginRequired;
  } else {
    const currentSize = position.size;
    if (currentSize === 0) {
      position.size = signedSize;
      position.entryPrice = price;
      position.margin = marginRequired;
      if (state.balance < marginRequired) {
        return { ok: false as const, error: "Insufficient free balance for margin" };
      }
      state.balance -= marginRequired;
    } else {
      const sameDirection = currentSize * signedSize > 0;
      if (sameDirection) {
        if (state.balance < marginRequired) {
          return { ok: false as const, error: "Insufficient free balance for margin" };
        }
        const newSize = currentSize + signedSize;
        const weightedEntry =
          (position.entryPrice * Math.abs(currentSize) + price * Math.abs(signedSize)) / Math.abs(newSize);
        position.size = newSize;
        position.entryPrice = weightedEntry;
        position.margin += marginRequired;
        state.balance -= marginRequired;
      } else {
        const closingSize = Math.min(Math.abs(currentSize), Math.abs(signedSize));
        const realized =
          closingSize * (price - position.entryPrice) * Math.sign(currentSize);
        state.realizedPnl += realized;
        state.balance += realized;

        const marginReleased = position.margin * (closingSize / Math.abs(currentSize));
        state.balance += marginReleased;
        position.margin -= marginReleased;

        const residualSize = currentSize + signedSize;
        if (residualSize === 0) {
          state.positions = positions.filter((p) => p.symbol !== symbol);
        } else if (Math.sign(residualSize) === Math.sign(currentSize)) {
          position.size = residualSize;
        } else {
          const remainingSize = Math.abs(residualSize);
          const remainingDirection = Math.sign(residualSize);
          const newMargin = (remainingSize * price) / leverage;
          if (state.balance < newMargin) {
            return { ok: false as const, error: "Insufficient free balance for margin" };
          }
          position.size = remainingDirection * remainingSize;
          position.entryPrice = price;
          position.margin = newMargin;
          state.balance -= newMargin;
        }
      }
    }
  }

  const trade: PaperTrade = {
    id: tradeId,
    time: tradeTime,
    symbol,
    side,
    size,
    price,
    leverage,
    realizedPnl: state.realizedPnl - prevState.realizedPnl,
  };

  state.trades = [trade, ...state.trades].slice(0, 100);

  return { ok: true as const, state };
}

export function PaperTradingProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, DEFAULT_STATE);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as PaperTradingState;
        dispatch({ type: "hydrate", payload: { ...parsed, hydrated: true } });
      } else {
        dispatch({ type: "hydrate", payload: { ...DEFAULT_STATE, hydrated: true } });
      }
    } catch {
      dispatch({ type: "hydrate", payload: { ...DEFAULT_STATE, hydrated: true } });
    }
  }, []);

  useEffect(() => {
    if (state.hydrated) {
      const { hydrated: _hydrated, ...serializable } = state;
      void _hydrated;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
    }
  }, [state]);

  const placeOrder = useCallback(
    (order: PaperOrder): PlaceOrderResult => {
      const id = `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
      const time = new Date().toISOString();
      const result = applyOrder(state, order, id, time);
      if (!result.ok) {
        return result;
      }
      dispatch({
        type: "placeOrder",
        payload: {
          order,
          id,
          time,
          realizedPnl: result.state.realizedPnl,
          newState: { ...result.state, hydrated: true },
        },
      });
      return { ok: true };
    },
    [state]
  );

  const reset = useCallback(() => {
    dispatch({ type: "reset" });
  }, []);

  const value = useMemo<PaperTradingContextShape>(
    () => ({
      state,
      placeOrder,
      reset,
    }),
    [placeOrder, reset, state]
  );

  return <PaperTradingContext.Provider value={value}>{children}</PaperTradingContext.Provider>;
}

export function usePaperTrading() {
  const context = useContext(PaperTradingContext);
  if (!context) {
    throw new Error("usePaperTrading must be used within a PaperTradingProvider");
  }
  return context;
}
