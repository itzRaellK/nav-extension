export function getResponseLanguageInstruction(text: string): string {
  return isLikelyPortuguese(text)
    ? "User-facing text must be written in Brazilian Portuguese."
    : "User-facing text must be written in the same natural language as the latest user message.";
}

function isLikelyPortuguese(text: string): boolean {
  const normalized = text.toLowerCase();

  if (/[ãõáéíóúâêôç]/i.test(text)) {
    return true;
  }

  const portugueseMarkers = [
    " olá ",
    " ola ",
    " você ",
    " voce ",
    " vamos ",
    " quero ",
    " preciso ",
    " formulário ",
    " formulario ",
    " seção ",
    " secao ",
    " arquivo ",
    " criar ",
    " editar ",
    " excluir ",
    " ajustar ",
  ];
  const padded = ` ${normalized.replace(/\s+/g, " ")} `;

  return portugueseMarkers.some((marker) => padded.includes(marker));
}
