const ENTITIES = new Map([
  ['"', "&quot;"],
  ["&", "&amp;"],
  ["'", "&#39;"],
  ["<", "&lt;"],
  [">", "&gt;"],
]);

export class Markup {
  readonly value: string;

  constructor(value: string) {
    this.value = value;
  }
}

type HtmlValue = Markup | number | string | undefined | HtmlValue[];

const render = (value: HtmlValue): string => {
  if (value === undefined) {
    return "";
  }

  if (value instanceof Markup) {
    return value.value;
  }

  return Array.isArray(value)
    ? value.map(render).join("")
    : String(value).replaceAll(
        /["&'<>]/gu,
        (match) => ENTITIES.get(match) ?? ""
      );
};

/** Escapes every interpolation except markup built by this same tag. */
export const html = (strings: TemplateStringsArray, ...values: HtmlValue[]) =>
  new Markup(
    strings
      .map((part, index) =>
        index < values.length ? part + render(values[index]) : part
      )
      .join("")
  );
