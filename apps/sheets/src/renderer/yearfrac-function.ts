/**
 * YEARFRAC with basis 1 (actual/actual) over at most one year.
 *
 * Univer divides the days by the average length of every calendar year the
 * dates touch, so 1 January 2023 to 1 January 2024 is 365 / 365.5 = 0.9986 and
 * INT() of it is 0 full years. OpenFormula 1.2 (4.11.7.7) averages only spans
 * longer than a year. A shorter one has a single year length: 366 days when a
 * 29 February falls in it, 365 otherwise.
 *
 * The builtin keeps the argument checks, the day count and all other cases:
 * dates in the same calendar year already have one year length, and longer
 * spans are averaged there too.
 *
 * Six functions for securities take the days over the same year length, so one
 * year at 5% was 5.007% in INTRATE. They get the same correction.
 */
import {
  FUNCTION_NAMES_DATE,
  FUNCTION_NAMES_FINANCIAL,
  IFunctionService,
  NumberValueObject,
  excelDateSerial,
  functionDate,
  functionFinancial,
  type ArrayValueObject,
  type BaseFunction,
  type BaseValueObject,
} from '@univerjs/engine-formula'

import type { UniverRuntime } from './univer-state'

type FunctionCtor = new (name: string) => BaseFunction

const DAY_MS = 86_400_000

const isLeapYear = (year: number): boolean => new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1

/// Calendar date of a whole 1900-system serial. Serials below 60 sit one day later
/// because Excel counts a 29 February 1900 that never existed.
function dateOf(serial: number): Date {
  return new Date(Date.UTC(1899, 11, serial < 60 ? 31 : 30) + serial * DAY_MS)
}

/// Days in the year for two dates in consecutive calendar years that are at
/// most one year apart; null for every other pair.
export function singleYearLength(from: number, to: number): 365 | 366 | null {
  const start = dateOf(from)
  const end = dateOf(to)
  const year = start.getUTCFullYear()
  if (end.getUTCFullYear() !== year + 1) return null
  const months = end.getUTCMonth() - start.getUTCMonth()
  if (months > 0 || (months === 0 && end.getUTCDate() > start.getUTCDate())) return null
  const hasLeapDay = [year, year + 1].some((candidate) => {
    if (!isLeapYear(candidate)) return false
    const leapDay = excelDateSerial(new Date(Date.UTC(candidate, 1, 29)))
    return from <= leapDay && leapDay <= to
  })
  return hasLeapDay ? 366 : 365
}

function scalar(value: BaseValueObject): BaseValueObject {
  return value.isArray() ? (value as ArrayValueObject).getFirstCell() : value
}

const isActualActual = (basis: BaseValueObject): boolean =>
  Math.floor(Number(scalar(basis).getValue())) === 1

function findBuiltin(
  functions: readonly (readonly unknown[])[],
  name: string,
): FunctionCtor | undefined {
  const entry = functions.find(([, builtinName]) => builtinName === name)
  return entry?.[0] as FunctionCtor | undefined
}

/// Whole serials of two date arguments, the earlier one first. Basis 3 is
/// days / 365, so counting from serial 0 reads a date the way the builtin does,
/// date text included.
function dateSerials(
  yearfrac: (...args: BaseValueObject[]) => BaseValueObject,
  dates: readonly BaseValueObject[],
): [from: number, to: number] {
  const zero = NumberValueObject.create(0)
  const actual365 = NumberValueObject.create(3)
  const serials = dates.map((date) =>
    // The nudge undoes the rounding of / 365 * 365 before the time is cut off.
    Math.floor(Number(yearfrac(zero, date, actual365).getValue()) * 365 + 1e-6),
  )
  return [Math.min(...serials), Math.max(...serials)]
}

export function createYearfracExecutor(): BaseFunction | null {
  const YearfracBuiltin = findBuiltin(functionDate, FUNCTION_NAMES_DATE.YEARFRAC)
  if (!YearfracBuiltin) return null

  class YearfracWithinYear extends YearfracBuiltin {
    override calculate(
      startDate: BaseValueObject,
      endDate: BaseValueObject,
      basis?: BaseValueObject,
    ): BaseValueObject {
      const builtin = (...args: BaseValueObject[]): BaseValueObject =>
        super.calculate(...args) as BaseValueObject
      const result = basis ? builtin(startDate, endDate, basis) : builtin(startDate, endDate)
      if (!basis || result.isError() || !isActualActual(basis)) return result

      const [from, to] = dateSerials(builtin, [startDate, endDate])
      const yearDays = singleYearLength(from, to)
      return yearDays === null ? result : NumberValueObject.create((to - from) / yearDays)
    }
  }

  return new YearfracWithinYear(FUNCTION_NAMES_DATE.YEARFRAC)
}

/// The functions whose formula has the days over the days in the year, each with
/// the position of its yearly rate, or null where the rate is the result. All of
/// them take the two dates first and the basis fifth.
const SECURITY_FUNCTIONS: readonly (readonly [name: string, rateAt: number | null])[] = [
  [FUNCTION_NAMES_FINANCIAL.ACCRINTM, 2],
  [FUNCTION_NAMES_FINANCIAL.DISC, null],
  [FUNCTION_NAMES_FINANCIAL.INTRATE, null],
  [FUNCTION_NAMES_FINANCIAL.PRICEDISC, 2],
  [FUNCTION_NAMES_FINANCIAL.RECEIVED, 3],
  [FUNCTION_NAMES_FINANCIAL.YIELDDISC, null],
]

export function createSecurityExecutors(): BaseFunction[] {
  const YearfracBuiltin = findBuiltin(functionDate, FUNCTION_NAMES_DATE.YEARFRAC)
  if (!YearfracBuiltin) return []
  const counter = new YearfracBuiltin(FUNCTION_NAMES_DATE.YEARFRAC)
  const yearfrac = (...args: BaseValueObject[]): BaseValueObject =>
    counter.calculate(...args) as BaseValueObject

  return SECURITY_FUNCTIONS.flatMap(([name, rateAt]) => {
    const Builtin = findBuiltin(functionFinancial, name)
    if (!Builtin) return []

    class SecurityWithinYear extends Builtin {
      override calculate(...args: BaseValueObject[]): BaseValueObject {
        const result = super.calculate(...args) as BaseValueObject
        const basis = args[4]
        if (!basis || result.isError() || !isActualActual(basis)) return result
        const yearDays = singleYearLength(...dateSerials(yearfrac, args.slice(0, 2)))
        if (yearDays === null) return result

        // Basis 3 has the same days over 365. The rate makes up for a year of 366.
        const scale = 365 / yearDays
        const inputs = args.slice(0, 4)
        if (rateAt !== null) {
          const rate = Number(scalar(inputs[rateAt]!).getValue())
          inputs[rateAt] = NumberValueObject.create(rate * scale)
        }
        const value = super.calculate(...inputs, NumberValueObject.create(3)) as BaseValueObject
        if (rateAt !== null || value.isError()) return value
        return NumberValueObject.create(Number(value.getValue()) / scale)
      }
    }

    return [new SecurityWithinYear(name)]
  })
}

export function installYearfracFix(runtime: UniverRuntime): { dispose(): void } {
  const functionService = runtime.univer.__getInjector().get(IFunctionService)
  const yearfrac = createYearfracExecutor()
  if (!yearfrac) return { dispose() {} }
  const executors = [yearfrac, ...createSecurityExecutors()]
  const originals = executors.map((executor) => functionService.getExecutor(executor.name))
  functionService.registerExecutors(...executors)
  // The builtins land in the registry a tick after the plugin registers, so a
  // registration made now can be overwritten by them.
  const timer = setTimeout(() => {
    const stale = executors.filter(
      (executor) => functionService.getExecutor(executor.name) !== executor,
    )
    if (stale.length > 0) functionService.registerExecutors(...stale)
  }, 0)
  return {
    dispose() {
      clearTimeout(timer)
      for (const original of originals) {
        if (original) functionService.registerExecutors(original)
      }
    },
  }
}
