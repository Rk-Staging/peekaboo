import type { ReportInput } from '../shared/types'
import type { ReportRow } from './db'
import type { TemplateStore } from './templates'

/** A saved report as export input. A template that was deleted since falls back to the default layout. */
export function inputFromReport(report: ReportRow, store: TemplateStore): ReportInput {
  const template = report.templateId ? store.items.find((item) => item.id === report.templateId) : undefined
  return {
    template,
    customFields: template ? report.customFields : undefined,
    title: report.title,
    severity: report.severity,
    steps: report.steps,
    expected: report.expected,
    actual: report.actual,
    url: report.url,
    environment: report.environment,
    console: report.console,
    network: report.network,
    createdAt: report.createdAt,
    attachmentNames: report.attachments.map((item) => item.name),
  }
}
