import type { Approval } from "../../../domain/classes/approval/Approval.js";
import { UrlPolicy } from "../../../domain/classes/security/UrlPolicy.js";
import type { ISourceCatalog } from "../../../ports/interfaces/docs/ISourceCatalog.js";
import type { RequestApproval } from "../approval/RequestApproval.js";

/** Asks permission to clone a repository. The URL is checked before a human is even asked. */
export class RequestClone {
  constructor(
    private readonly catalog: ISourceCatalog,
    private readonly requestApproval: RequestApproval,
  ) {}

  async execute(rawUrl: string, reason: string): Promise<Approval> {
    const url = new UrlPolicy(this.catalog.repositoryHosts()).check(rawUrl);
    return await this.requestApproval.execute("clone", url.href, reason);
  }
}
