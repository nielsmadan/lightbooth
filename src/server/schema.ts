import type { z } from "zod";

type Camel<S extends string> = S extends `${infer Head}_${infer Tail}`
  ? `${Head}${Capitalize<Camel<Tail>>}`
  : S;

export type CamelKeys<T> = { [K in keyof T as K extends string ? Camel<K> : K]: T[K] };

const camel = (key: string): string =>
  key.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());

export function camelKeys<S extends z.ZodType<Record<string, unknown>>>(schema: S) {
  return schema.transform(
    (value) =>
      Object.fromEntries(
        Object.entries(value).map(([key, field]) => [camel(key), field]),
      ) as CamelKeys<z.output<S>>,
  );
}

export function orNull<S extends z.ZodType>(schema: S) {
  return schema.nullish().transform((value): z.output<S> | null => value ?? null);
}
