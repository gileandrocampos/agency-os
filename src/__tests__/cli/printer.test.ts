import { afterEach, describe, expect, it, vi } from 'vitest';
import { printError, printInfo, printSuccess } from '../../cli/output/printer';

describe('CLI - impressao padronizada', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('imprime informacao no fluxo de saida', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    printInfo('Mensagem informativa');

    expect(write).toHaveBeenCalledWith('ℹ️ Mensagem informativa\n');
  });

  it('imprime sucesso no fluxo de saida', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    printSuccess('Operacao concluida');

    expect(write).toHaveBeenCalledWith('✔ Operacao concluida\n');
  });

  it('imprime erro no fluxo de erro', () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    printError('Falha na operacao');

    expect(write).toHaveBeenCalledWith('❌ Falha na operacao\n');
  });
});
