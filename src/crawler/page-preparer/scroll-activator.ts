import { Page } from 'playwright';
import { PreparationStep, PreparationStepResult } from '../../types/preparation';

export class ScrollActivator implements PreparationStep {
  readonly name = 'scroll-activator';

  constructor(
    private readonly scrollDelay: number,
    private readonly maxScrollSteps: number,
    private readonly beforeScrollDelay?: () => Promise<number>,
    private readonly maxScrollTimeMs: number = 30000,
  ) {}

  async run(page: Page): Promise<PreparationStepResult> {
    const start = Date.now();
    try {
      const scrollHeight = await page.evaluate(() => document.body.scrollHeight);
      const viewportHeight = page.viewportSize()?.height ?? 768;
      const steps = Math.min(Math.ceil(scrollHeight / viewportHeight), this.maxScrollSteps);
      let executedSteps = 0;

      for (let i = 1; i <= steps; i++) {
        if (Date.now() - start >= this.maxScrollTimeMs) {
          break;
        }
        if (this.beforeScrollDelay !== undefined) {
          await this.beforeScrollDelay();
        }

        if (Date.now() - start >= this.maxScrollTimeMs) {
          break;
        }
        await page.evaluate((y) => window.scrollTo(0, y), i * viewportHeight);
        const remainingTime = Math.max(0, this.maxScrollTimeMs - (Date.now() - start));
        const delay = Math.min(Math.max(0, this.scrollDelay), remainingTime);
        await new Promise<void>((resolve) => setTimeout(resolve, delay));
        executedSteps++;
      }

      await page.evaluate(() => window.scrollTo(0, 0));

      return {
        name: this.name,
        executed: true,
        success: true,
        durationMs: Date.now() - start,
        detail: `Scrolled ${executedSteps} steps`,
      };
    } catch (error) {
      return {
        name: this.name,
        executed: true,
        success: false,
        durationMs: Date.now() - start,
        detail: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
