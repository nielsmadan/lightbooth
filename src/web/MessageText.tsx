export function MessageText({ text }: { text: string }) {
  return <span className="ui-message">{text.replace(/(\\r)?\\n/g, "\n")}</span>;
}
