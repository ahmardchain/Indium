use anchor_lang::{
    prelude::*,
    solana_program::sysvar::instructions::{get_instruction_relative, ID as INSTRUCTIONS_ID},
    system_program::{self, Transfer},
};
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, Mint, Token, TokenAccount, TransferChecked},
};
use ephemeral_rollups_sdk::{
    access_control::{
        instructions::CreateEphemeralPermissionCpi,
        structs::{
            EphemeralMembersArgs, EphemeralPermission, Member, PERMISSION_SEED, TX_LOGS_FLAG,
        },
    },
    anchor::{commit, delegate, ephemeral},
    consts::{EPHEMERAL_VAULT_ID, MAGIC_PROGRAM_ID, PERMISSION_PROGRAM_ID},
    cpi::DelegateConfig,
    ephem::MagicIntentBundleBuilder,
};

declare_id!("38i7ZC4XLM8CWaaRfyyBjqRojmwQEwodGDQRcJmrCW7W");

const SET: &[u8] = b"set";
const TAB: &[u8] = b"tab";
const USDC: Pubkey = pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const TEE: Pubkey = pubkey!("MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo");
const ESPL: Pubkey = pubkey!("SPLxh1LVZzEkX99H6rqYizhytLWPZVV296zyYDPagv2");
const UNIT: u64 = 1_000_000;
const DEPOSIT: u64 = 10 * UNIT;
const COVER: u64 = 3 * UNIT;
const MAX_RECEIPTS: usize = 10;
const OPEN: u8 = 0;
const CLOSED: u8 = 1;
const SETTLED: u8 = 2;
const TIP: u8 = 1;
const ARRIVAL: u8 = 2;

#[ephemeral]
#[program]
pub mod greenroom {
    use super::*;

    pub fn create_set(ctx: Context<CreateSet>, nonce: u64, viewer: Pubkey) -> Result<()> {
        let host = ctx.accounts.host.key();
        require!(
            viewer != host && viewer != Pubkey::default(),
            GreenroomError::InvalidViewer
        );
        ctx.accounts.set.set_inner(Set {
            host,
            viewer,
            nonce,
            status: OPEN,
            tip_count: 0,
            pot: 0,
        });
        ctx.accounts.tab.set_inner(Tab {
            set: ctx.accounts.set.key(),
            balance: 0,
            receipt_count: 0,
            covered: false,
            receipts: [Receipt::default(); MAX_RECEIPTS],
        });

        for account in [
            ctx.accounts.set.to_account_info(),
            ctx.accounts.tab.to_account_info(),
        ] {
            system_program::transfer(
                CpiContext::new(
                    ctx.accounts.system_program.to_account_info(),
                    Transfer {
                        from: ctx.accounts.host.to_account_info(),
                        to: account,
                    },
                ),
                ephemeral_rollups_sdk::ephemeral_accounts::rent(
                    EphemeralPermission::size_of(2) as u32
                ),
            )?;
        }
        Ok(())
    }

    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        require_eq!(amount, DEPOSIT, GreenroomError::InvalidAmount);
        require_eq!(ctx.accounts.set.status, OPEN, GreenroomError::SetClosed);
        require_eq!(ctx.accounts.tab.balance, 0, GreenroomError::AlreadyFunded);
        token::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked {
                    from: ctx.accounts.viewer_tokens.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.viewer.to_account_info(),
                },
            ),
            amount,
            6,
        )?;
        ctx.accounts.tab.balance = amount;
        Ok(())
    }

    pub fn delegate_set(ctx: Context<DelegateSet>, nonce: u64) -> Result<()> {
        {
            let mut data: &[u8] = &ctx.accounts.set.try_borrow_data()?;
            require_eq!(
                Set::try_deserialize(&mut data)?.status,
                OPEN,
                GreenroomError::SetClosed
            );
            let mut data: &[u8] = &ctx.accounts.tab.try_borrow_data()?;
            require_eq!(
                Tab::try_deserialize(&mut data)?.balance,
                DEPOSIT,
                GreenroomError::NotFunded
            );
        }
        let host = ctx.accounts.host.key();
        let set = ctx.accounts.set.key();
        let config = || DelegateConfig {
            validator: Some(TEE),
            commit_frequency_ms: u32::MAX,
        };
        ctx.accounts.delegate_set(
            &ctx.accounts.host,
            &[SET, host.as_ref(), &nonce.to_le_bytes()],
            config(),
        )?;
        ctx.accounts
            .delegate_tab(&ctx.accounts.host, &[TAB, set.as_ref()], config())?;
        Ok(())
    }

    pub fn lock_privacy(ctx: Context<LockPrivacy>) -> Result<()> {
        let room_key = ctx.accounts.set.key();
        let room = &ctx.accounts.set;
        let nonce = room.nonce.to_le_bytes();
        let members = [room.host, room.viewer];
        let set_bump = [ctx.bumps.set];
        let tab_bump = [ctx.bumps.tab];
        for (account, permission, seeds) in [
            (
                room.to_account_info(),
                ctx.accounts.set_permission.to_account_info(),
                &[SET, room.host.as_ref(), nonce.as_ref(), set_bump.as_ref()][..],
            ),
            (
                ctx.accounts.tab.to_account_info(),
                ctx.accounts.tab_permission.to_account_info(),
                &[TAB, room_key.as_ref(), tab_bump.as_ref()][..],
            ),
        ] {
            CreateEphemeralPermissionCpi {
                payer: account.clone(),
                permissioned_account: account,
                permission,
                vault: ctx.accounts.ephemeral_vault.to_account_info(),
                magic_program: ctx.accounts.magic_program.to_account_info(),
                permission_program: ctx.accounts.permission_program.to_account_info(),
                args: EphemeralMembersArgs {
                    is_private: true,
                    members: members
                        .iter()
                        .map(|pubkey| Member {
                            pubkey: *pubkey,
                            flags: TX_LOGS_FLAG,
                        })
                        .collect(),
                },
            }
            .invoke_signed(&[seeds])?;
        }
        Ok(())
    }

    pub fn tip(ctx: Context<Spend>, amount: u64) -> Result<()> {
        require!(
            [UNIT, 2 * UNIT, 5 * UNIT].contains(&amount),
            GreenroomError::InvalidAmount
        );
        spend(ctx.accounts, amount, TIP)
    }

    pub fn pay_cover(ctx: Context<Spend>, amount: u64) -> Result<()> {
        require_eq!(amount, COVER, GreenroomError::InvalidAmount);
        require!(!ctx.accounts.tab.covered, GreenroomError::AlreadyCovered);
        spend(ctx.accounts, amount, ARRIVAL)
    }

    pub fn close_set(ctx: Context<CloseSet>) -> Result<()> {
        let room = &mut ctx.accounts.set;
        require_eq!(room.status, OPEN, GreenroomError::SetClosed);

        // The delegation program only receives the redacted journal and settlement totals.
        let tab = &mut ctx.accounts.tab;
        tab.receipts.fill(Receipt::default());
        tab.receipt_count = 0;
        tab.covered = false;
        room.status = CLOSED;
        room.exit(&ID)?;
        tab.exit(&ID)?;

        MagicIntentBundleBuilder::new(
            ctx.accounts.host.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit_and_undelegate(&[room.to_account_info(), tab.to_account_info()])
        .build_and_invoke()?;
        Ok(())
    }

    pub fn release(ctx: Context<Release>) -> Result<()> {
        let room = &mut ctx.accounts.set;
        let tab = &mut ctx.accounts.tab;
        require_eq!(room.status, CLOSED, GreenroomError::NotClosed);
        if room.pot > 0 {
            // Require the documented eSPL private base-to-base shuttle immediately
            // after release, so a failure rolls back the payout and refund together.
            let next = get_instruction_relative(1, &ctx.accounts.instructions.to_account_info())
                .map_err(|_| error!(GreenroomError::PrivatePayoutRequired))?;
            let queue =
                Pubkey::find_program_address(&[b"queue", USDC.as_ref(), TEE.as_ref()], &ESPL).0;
            require!(
                next.program_id == ESPL
                    && next.data.first() == Some(&25)
                    && next.data.get(5..13) == Some(&room.pot.to_le_bytes())
                    && next
                        .accounts
                        .get(5)
                        .is_some_and(|account| account.pubkey == room.host && account.is_signer)
                    && next
                        .accounts
                        .get(16)
                        .is_some_and(|account| account.pubkey == ctx.accounts.host_tokens.key())
                    && next
                        .accounts
                        .get(18)
                        .is_some_and(|account| account.pubkey == queue),
                GreenroomError::PrivatePayoutRequired
            );
        }

        let nonce = room.nonce.to_le_bytes();
        let bump = [ctx.bumps.set];
        let seeds: &[&[u8]] = &[SET, room.host.as_ref(), &nonce, &bump];
        for (recipient, amount) in [
            (ctx.accounts.host_tokens.to_account_info(), room.pot),
            (ctx.accounts.viewer_tokens.to_account_info(), tab.balance),
        ] {
            if amount > 0 {
                token::transfer_checked(
                    CpiContext::new_with_signer(
                        ctx.accounts.token_program.to_account_info(),
                        TransferChecked {
                            from: ctx.accounts.vault.to_account_info(),
                            mint: ctx.accounts.mint.to_account_info(),
                            to: recipient,
                            authority: room.to_account_info(),
                        },
                        &[seeds],
                    ),
                    amount,
                    6,
                )?;
            }
        }
        room.status = SETTLED;
        room.pot = 0;
        tab.balance = 0;
        Ok(())
    }
}

fn spend(accounts: &mut Spend, amount: u64, kind: u8) -> Result<()> {
    let room = &mut accounts.set;
    let tab = &mut accounts.tab;
    require_eq!(room.status, OPEN, GreenroomError::SetClosed);
    let index = usize::from(tab.receipt_count);
    require!(index < MAX_RECEIPTS, GreenroomError::TabFull);
    require!(tab.balance >= amount, GreenroomError::InsufficientBalance);
    tab.balance -= amount;
    tab.receipts[index] = Receipt { kind, amount };
    tab.receipt_count += 1;
    tab.covered |= kind == ARRIVAL;
    room.pot += amount;
    room.tip_count += u8::from(kind == TIP);
    Ok(())
}

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct CreateSet<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    #[account(init, payer = host, space = 8 + Set::INIT_SPACE, seeds = [SET, host.key().as_ref(), &nonce.to_le_bytes()], bump)]
    pub set: Account<'info, Set>,
    #[account(init, payer = host, space = 8 + Tab::INIT_SPACE, seeds = [TAB, set.key().as_ref()], bump)]
    pub tab: Account<'info, Tab>,
    #[account(address = USDC)]
    pub mint: Account<'info, Mint>,
    #[account(init, payer = host, associated_token::mint = mint, associated_token::authority = set)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    pub viewer: Signer<'info>,
    #[account(has_one = viewer)]
    pub set: Account<'info, Set>,
    #[account(mut, has_one = set, seeds = [TAB, set.key().as_ref()], bump)]
    pub tab: Account<'info, Tab>,
    #[account(address = USDC)]
    pub mint: Account<'info, Mint>,
    #[account(mut, associated_token::mint = mint, associated_token::authority = viewer)]
    pub viewer_tokens: Account<'info, TokenAccount>,
    #[account(mut, associated_token::mint = mint, associated_token::authority = set)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[delegate]
#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct DelegateSet<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    /// CHECK: Seed and owner constraints bind the account to this host and program.
    #[account(mut, del, owner = ID, seeds = [SET, host.key().as_ref(), &nonce.to_le_bytes()], bump)]
    pub set: UncheckedAccount<'info>,
    /// CHECK: The tab PDA and owner are validated before delegation.
    #[account(mut, del, owner = ID, seeds = [TAB, set.key().as_ref()], bump)]
    pub tab: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct LockPrivacy<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    #[account(mut, has_one = host, seeds = [SET, set.host.as_ref(), &set.nonce.to_le_bytes()], bump)]
    pub set: Account<'info, Set>,
    #[account(mut, has_one = set, seeds = [TAB, set.key().as_ref()], bump)]
    pub tab: Account<'info, Tab>,
    /// CHECK: Created by the Permission Program on the PER.
    #[account(mut, seeds = [PERMISSION_SEED, set.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub set_permission: UncheckedAccount<'info>,
    /// CHECK: Created by the Permission Program on the PER.
    #[account(mut, seeds = [PERMISSION_SEED, tab.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub tab_permission: UncheckedAccount<'info>,
    /// CHECK: MagicBlock's ephemeral rent vault.
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub ephemeral_vault: UncheckedAccount<'info>,
    /// CHECK: MagicBlock runtime program.
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: UncheckedAccount<'info>,
    /// CHECK: MagicBlock Permission Program.
    #[account(address = PERMISSION_PROGRAM_ID)]
    pub permission_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Spend<'info> {
    pub viewer: Signer<'info>,
    #[account(mut, has_one = viewer)]
    pub set: Account<'info, Set>,
    #[account(mut, has_one = set, seeds = [TAB, set.key().as_ref()], bump)]
    pub tab: Account<'info, Tab>,
    /// CHECK: The program only initializes this PDA with private ACLs.
    #[account(owner = PERMISSION_PROGRAM_ID, seeds = [PERMISSION_SEED, set.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub set_permission: UncheckedAccount<'info>,
    /// CHECK: The program only initializes this PDA with private ACLs.
    #[account(owner = PERMISSION_PROGRAM_ID, seeds = [PERMISSION_SEED, tab.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub tab_permission: UncheckedAccount<'info>,
}

#[commit]
#[derive(Accounts)]
pub struct CloseSet<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    #[account(mut, has_one = host)]
    pub set: Account<'info, Set>,
    #[account(mut, has_one = set, seeds = [TAB, set.key().as_ref()], bump)]
    pub tab: Account<'info, Tab>,
    /// CHECK: The program only initializes this PDA with private ACLs.
    #[account(owner = PERMISSION_PROGRAM_ID, seeds = [PERMISSION_SEED, set.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub set_permission: UncheckedAccount<'info>,
    /// CHECK: The program only initializes this PDA with private ACLs.
    #[account(owner = PERMISSION_PROGRAM_ID, seeds = [PERMISSION_SEED, tab.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub tab_permission: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Release<'info> {
    pub host: Signer<'info>,
    #[account(mut, has_one = host, has_one = viewer, seeds = [SET, set.host.as_ref(), &set.nonce.to_le_bytes()], bump)]
    pub set: Account<'info, Set>,
    #[account(mut, has_one = set, seeds = [TAB, set.key().as_ref()], bump)]
    pub tab: Account<'info, Tab>,
    /// CHECK: Only the associated USDC account of the recorded viewer can receive the refund.
    pub viewer: UncheckedAccount<'info>,
    #[account(address = USDC)]
    pub mint: Account<'info, Mint>,
    #[account(mut, associated_token::mint = mint, associated_token::authority = set)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, associated_token::mint = mint, associated_token::authority = host)]
    pub host_tokens: Account<'info, TokenAccount>,
    #[account(mut, associated_token::mint = mint, associated_token::authority = viewer)]
    pub viewer_tokens: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    /// CHECK: Restricted to the Solana instructions sysvar.
    #[account(address = INSTRUCTIONS_ID)]
    pub instructions: UncheckedAccount<'info>,
}

#[account]
#[derive(InitSpace)]
pub struct Set {
    pub host: Pubkey,
    pub viewer: Pubkey,
    pub nonce: u64,
    pub status: u8,
    pub tip_count: u8,
    pub pot: u64,
}

#[account]
#[derive(InitSpace)]
pub struct Tab {
    pub set: Pubkey,
    pub balance: u64,
    pub receipt_count: u8,
    pub covered: bool,
    pub receipts: [Receipt; MAX_RECEIPTS],
}

#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, Default)]
pub struct Receipt {
    pub kind: u8,
    pub amount: u64,
}

#[error_code]
pub enum GreenroomError {
    #[msg("Choose a viewer wallet distinct from the host.")]
    InvalidViewer,
    #[msg("This tab does not accept that amount.")]
    InvalidAmount,
    #[msg("This set has closed.")]
    SetClosed,
    #[msg("The tab already has a deposit.")]
    AlreadyFunded,
    #[msg("The viewer must deposit before delegation.")]
    NotFunded,
    #[msg("Cover has already been paid.")]
    AlreadyCovered,
    #[msg("This tab is full.")]
    TabFull,
    #[msg("The balance is too low for this payment.")]
    InsufficientBalance,
    #[msg("The set must be closed and unsettled.")]
    NotClosed,
    #[msg("Release must be followed by the matching MagicBlock private payout.")]
    PrivatePayoutRequired,
}
