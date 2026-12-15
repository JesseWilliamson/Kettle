export type FactoryIssue = {
  title: string;
  acceptance: string[];
  files: string[];
};
export function factoryIssue(value: unknown): FactoryIssue;

export function nonblank(value: unknown): value is string;
