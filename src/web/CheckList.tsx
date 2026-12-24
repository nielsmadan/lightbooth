import type { ReactNode } from "react";
import { Disclosure, Icon, RowList } from "./ui";

interface CheckListProps<T> {
  items: readonly T[];
  passes: (item: T) => boolean;
  word: string;
  children: (item: T) => ReactNode;
}

export function CheckList<T>({ items, passes, word, children }: CheckListProps<T>) {
  const failing = items.filter((item) => !passes(item));
  const passing = items.filter(passes);
  return (
    <>
      {failing.length > 0 ? <RowList>{failing.map(children)}</RowList> : null}
      {passing.length > 0 ? (
        <Disclosure
          summary={
            <span className="ui-summary ui-ok-text">
              <Icon name="tick" size={18} />
              {`${passing.length} ${word}`}
            </span>
          }
        >
          <RowList>{passing.map(children)}</RowList>
        </Disclosure>
      ) : null}
    </>
  );
}
