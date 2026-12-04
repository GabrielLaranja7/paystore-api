// Validação de CPF e CNPJ (dígitos verificadores).

function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

function allEqual(digits: string): boolean {
  return /^(\d)\1+$/.test(digits);
}

export function isValidCpf(input: string): boolean {
  const cpf = onlyDigits(input);
  if (cpf.length !== 11 || allEqual(cpf)) return false;
  for (const size of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < size; i++) sum += Number(cpf[i]) * (size + 1 - i);
    const check = ((sum * 10) % 11) % 10;
    if (check !== Number(cpf[size])) return false;
  }
  return true;
}

export function isValidCnpj(input: string): boolean {
  const cnpj = onlyDigits(input);
  if (cnpj.length !== 14 || allEqual(cnpj)) return false;
  const calc = (size: number): number => {
    const weights =
      size === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < size; i++) sum += Number(cnpj[i]) * weights[i];
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(cnpj[12]) && calc(13) === Number(cnpj[13]);
}

export function normalizeDocument(value: string): string {
  return onlyDigits(value);
}

// Mostra só os 2 últimos dígitos, para não vazar dado pessoal nas respostas.
export function maskDocument(value: string): string {
  const d = onlyDigits(value);
  return `${"*".repeat(Math.max(d.length - 2, 0))}${d.slice(-2)}`;
}
