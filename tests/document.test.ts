import { describe, expect, it } from "vitest";
import { isValidCnpj, isValidCpf, maskDocument } from "../src/lib/document";

describe("validação de documentos", () => {
  it("aceita CPF válido, com ou sem pontuação", () => {
    expect(isValidCpf("11032341882")).toBe(true);
    expect(isValidCpf("110.323.418-82")).toBe(true);
  });
  it("rejeita CPF com dígito errado, repetido ou curto", () => {
    expect(isValidCpf("11032341883")).toBe(false);
    expect(isValidCpf("11111111111")).toBe(false);
    expect(isValidCpf("123")).toBe(false);
  });
  it("valida CNPJ", () => {
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11222333000182")).toBe(false);
    expect(isValidCnpj("00000000000000")).toBe(false);
  });
  it("mascara o documento", () => {
    expect(maskDocument("11032341882")).toBe("*********82");
  });
});
