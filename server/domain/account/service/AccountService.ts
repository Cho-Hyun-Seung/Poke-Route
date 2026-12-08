import type { AccountRepository } from '../repository/AccountRepository';

export class AccountService {
  constructor(private readonly accounts: Pick<AccountRepository, 'deleteAccount'>) {}

  deleteAccount(token: string) {
    return this.accounts.deleteAccount(token);
  }
}
