import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe('Kreditrechner E2E & Accessibility', () => {
  test('walks through all main views and verifies reference calculations', async ({ page }) => {
    await page.goto('/');

    // 01 / Übersicht
    await expect(page.getByRole('heading', { name: 'Finanzierungsübersicht' })).toBeVisible();
    await expect(page.getByText('934,57 €')).toBeVisible();

    // Project switch via dropdown
    await page.getByLabel('Finanzierungsprojekt auswählen').selectOption('demo-fahrzeug');
    await expect(page.getByText('572,70 €').first()).toBeVisible();
    await page.getByLabel('Finanzierungsprojekt auswählen').selectOption('demo-hauskauf-2027');
    await expect(page.getByText('1.885,00 €').first()).toBeVisible();
    await page.getByLabel('Finanzierungsprojekt auswählen').selectOption('demo-eigenheim');
    await expect(page.getByText('934,57 €')).toBeVisible();

    // Global Stichtag update
    const dateInput = page.getByLabel('Datum:');
    await dateInput.fill('2032-12-31');
    await expect(page.getByText('166.067 €')).toBeVisible();

    // 02 / Darlehen + Tilgungspläne
    await page.getByRole('button', { name: 'Darlehen', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Darlehen verwalten' })).toBeVisible();

    // KfW-Programmvorlage rückwirkend: KfW 124, Zusage im September 2017
    await page.getByRole('row', { name: /KfW-Wohneigentum \(124\)/ }).click();
    await page.getByLabel('Förderprogramm').selectOption('124');
    await page.getByLabel('Laufzeitvariante').selectOption('25-3-10');
    const zusage = page.getByLabel('Datum der Zusage');
    await zusage.fill('2017-11-15');
    await expect(page.getByTestId('kfw-rate')).toContainText('kein Sollzins belegt');
    await expect(page.getByTestId('kfw-rate')).toContainText('1,65 % ab 27.06.2018');
    await zusage.fill('2017-09-15');
    await expect(page.getByTestId('kfw-rate')).toContainText('1,50 % (effektiv 1,51 %)');
    await page.getByRole('button', { name: 'Vorlage übernehmen' }).click();
    await expect(page.getByText('Vorlage übernommen und lokal gespeichert.')).toBeVisible();
    await expect(
      page.getByText(
        'Nicht überschrieben, weil bestätigt: Erste Zahlung, Zinsbindung bis, Monatliche Rate.'
      )
    ).toBeVisible();
    await expect(page.getByLabel('Nominaler Sollzins (%)')).toHaveValue('1.5');
    await expect(page.getByLabel('Monatliche Rate (€)')).toHaveValue('214.32');

    await page.getByRole('button', { name: 'Tilgungspläne' }).click();
    await expect(page.getByRole('button', { name: 'CSV herunterladen' })).toBeVisible();

    // 03 / Anschlussfinanzierung
    await page.getByRole('button', { name: 'Anschlussfinanzierung', exact: true }).click();
    await expect(page.getByRole('heading', { name: /verlängern oder ablösen/i })).toBeVisible();
    await page.getByLabel('Neuer Sollzins (%)').fill('4.5');
    await expect(page.getByText('Ratenaufteilung am Anschlussdatum')).toBeVisible();

    // Was wäre wenn
    await page.getByRole('button', { name: 'Was wäre wenn', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Was wäre wenn', level: 1 })).toBeVisible();
    await page.getByLabel('Betrag (€)').first().fill('20000');
    await expect(page.getByRole('columnheader', { name: 'Mit Änderungen' })).toBeVisible();
    await expect(page.getByRole('cell', { name: /weniger$/ }).first()).toBeVisible();

    // 04 / Szenarien & Zinsrisiko
    await page.getByRole('button', { name: 'Szenarien', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Szenarien und Zinsrisiko' })).toBeVisible();
    await page.getByRole('button', { name: 'Zinsrisiko-Matrix & Heatmap' }).click();
    await expect(page.getByText('Zinsrisiko-Heatmap')).toBeVisible();

    // Kauf oder Leasing (Vergleichsrechner)
    await page.getByRole('button', { name: 'Kauf oder Leasing', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Kauf oder Leasing', level: 1 })).toBeVisible();
    await page.getByLabel('Monatsrate (€)').fill('300');
    await page.getByLabel('Gewerblich').check();
    await expect(page.getByText('Ertragsteuer-Effekt')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Kipppunkte' })).toBeVisible();

    // 05 / Zielplanung & Liquidität
    await page.getByRole('button', { name: 'Zielplanung', exact: true }).click();
    await expect(page.getByText('Kapitalbedarf nach Anschlusszins')).toBeVisible();
    await page.getByRole('button', { name: 'Liquidität & Anlage' }).click();
    await expect(page.getByText('Break-even Anlagerendite (vor Steuern)')).toBeVisible();

    // Import / Export & Einstellungen (Dark Mode + user-controlled storage protection)
    await page.getByRole('button', { name: 'Import / Export', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Import, Export & Berichte' })).toBeVisible();
    await expect(page.getByText('Direktes Speichern in lokale Datei')).toBeVisible();

    // PDF-Bericht wird lokal per WASM erzeugt und heruntergeladen
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Bericht als PDF herunterladen', exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('finanzierungsbericht-demo-eigenheim-2032-12-31.pdf');
    const pdfPath = test.info().outputPath('bericht.pdf');
    await download.saveAs(pdfPath);
    expect(readFileSync(pdfPath).subarray(0, 5).toString()).toBe('%PDF-');
    await expect(page.getByText('Bericht als PDF erstellt (lokal im Browser).')).toBeVisible();

    await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
    await expect(page.getByText('Browser-Speicherschutz')).toBeVisible();
    await page.getByRole('button', { name: 'Dunkel', exact: true }).first().click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // Verify persistence across full page reload (active tab, dark theme, and Stichtag)
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Einstellungen & Datenschutz' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Übersicht', exact: true }).click();
    await expect(page.getByLabel('Datum:')).toHaveValue('2032-12-31');
  });

  test('passes WCAG 2.2 AA accessibility audit on main app and methodology page', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Finanzierungsübersicht' })).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);

    await page.getByRole('button', { name: 'Darlehen', exact: true }).click();
    await page.getByRole('row', { name: /KfW-Wohneigentum \(124\)/ }).click();
    await expect(page.getByLabel('Förderprogramm')).toBeVisible();
    const loansResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(loansResults.violations).toEqual([]);

    await page.getByRole('button', { name: 'Kauf oder Leasing', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Kauf oder Leasing', level: 1 })).toBeVisible();
    await page.getByLabel('Gewerblich').check();
    const acquisitionResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(acquisitionResults.violations).toEqual([]);

    await page.getByRole('button', { name: 'Was wäre wenn', exact: true }).click();
    await page.getByLabel('Betrag (€)').first().fill('20000');
    await page.getByLabel('Rate für einige Monate senken, aussetzen oder erhöhen').check();
    await expect(page.getByText(/deckt die Zinsen nicht/)).toBeVisible();
    const whatIfResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(whatIfResults.violations).toEqual([]);

    await page.goto('/rechenweg/');
    await expect(
      page.getByRole('heading', { name: 'Rechenweg & Finanzmathematische Methodik' })
    ).toBeVisible();
    const methodResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(methodResults.violations).toEqual([]);
  });
});
