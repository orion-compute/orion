// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title OrionVault
/// @notice Non-custodial prepaid balance for ORION compute.
///         - Anyone deposits USDG for an ORION account (the 20-byte id printed by `orion account`).
///           The first depositor becomes the account's payer: the only address that can refund it.
///         - The node can only *settle* compute that was used, up to a fixed daily cap per account.
///           Settled fees are split on the spot: treasuryBps to the treasury, the rest to the buyback wallet.
///         - There is NO function that lets the owner or anyone else take a user's balance.
///         - The payer can always get the unused balance back: requestRefund, wait REFUND_DELAY
///           (so the node can settle the last seconds it already ran), then refund.
///         - A new node address only takes effect after NODE_DELAY, so payers can leave first if they disagree.
interface IERC20 {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
}

contract OrionVault {
    struct Account {
        uint128 balance;      // unused USDG (6 decimals), owned by the payer
        address payer;        // who can refund; set by the first deposit
        uint64 refundAt;      // when a requested refund can be executed (0 = none pending)
        uint128 refundAmount; // amount requested
        uint64 day;           // UTC day of settledToday
        uint128 settledToday; // settled on `day`, capped by dailyCap
    }

    IERC20 public immutable token;
    uint16 public immutable treasuryBps;   // share of every settlement that goes to the treasury, rest to buyback
    uint128 public immutable dailyCap;     // max the node can settle per account per UTC day
    uint64 public constant REFUND_DELAY = 10 minutes;
    uint64 public constant NODE_DELAY = 2 days;

    address public admin;
    address public node;
    address public pendingNode;
    uint64 public pendingNodeAt;
    address public treasury;
    address public buyback;

    mapping(bytes20 => Account) public accounts;
    uint256 public totalBalance;   // sum of all unused balances (always backed 1:1 by tokens held here)
    uint256 public totalSettled;
    uint256 public totalToBuyback;

    event Deposit(bytes20 indexed account, address indexed from, uint256 amount);
    event Settle(bytes20 indexed account, uint256 amount, uint256 toTreasury, uint256 toBuyback, bytes32 usage);
    event RefundRequested(bytes20 indexed account, address indexed payer, uint256 amount, uint64 at);
    event Refund(bytes20 indexed account, address indexed payer, uint256 amount);
    event PayerChanged(bytes20 indexed account, address indexed previous, address indexed next);
    event NodeProposed(address indexed next, uint64 at);
    event NodeChanged(address indexed previous, address indexed next);
    event Wallets(address treasury, address buyback);
    event AdminChanged(address indexed previous, address indexed next);

    error ZeroAmount();
    error ZeroAccount();
    error ZeroAddress();
    error NotAdmin();
    error NotNode();
    error NotPayer();
    error TooEarly();
    error NoRefund();
    error OverBalance();
    error OverDailyCap();
    error TransferFailed();
    error BadBps();

    constructor(IERC20 token_, address admin_, address node_, address treasury_, address buyback_, uint16 treasuryBps_, uint128 dailyCap_) {
        if (address(token_) == address(0) || admin_ == address(0) || node_ == address(0) || treasury_ == address(0) || buyback_ == address(0)) revert ZeroAddress();
        if (treasuryBps_ > 10_000) revert BadBps();
        if (dailyCap_ == 0) revert ZeroAmount();
        token = token_; treasuryBps = treasuryBps_; dailyCap = dailyCap_;
        admin = admin_; node = node_; treasury = treasury_; buyback = buyback_;
        emit AdminChanged(address(0), admin_);
        emit NodeChanged(address(0), node_);
        emit Wallets(treasury_, buyback_);
    }

    // ---------- users ----------

    /// @notice Adds `amount` USDG (approve this vault first) to `account`. The first depositor becomes its payer.
    function deposit(bytes20 account, uint256 amount) external {
        if (amount == 0) revert ZeroAmount();
        if (account == bytes20(0)) revert ZeroAccount();
        Account storage a = accounts[account];
        if (a.payer == address(0)) { a.payer = msg.sender; emit PayerChanged(account, address(0), msg.sender); }
        _call(abi.encodeCall(IERC20.transferFrom, (msg.sender, address(this), amount)));
        a.balance += uint128(amount);
        totalBalance += amount;
        emit Deposit(account, msg.sender, amount);
    }

    /// @notice Starts a refund of `amount` (or everything, with type(uint256).max). Executable after REFUND_DELAY.
    function requestRefund(bytes20 account, uint256 amount) external {
        Account storage a = accounts[account];
        if (msg.sender != a.payer) revert NotPayer();
        if (amount == 0) revert ZeroAmount();
        uint64 at = uint64(block.timestamp) + REFUND_DELAY;
        a.refundAt = at;
        a.refundAmount = amount > a.balance ? a.balance : uint128(amount);
        emit RefundRequested(account, msg.sender, a.refundAmount, at);
    }

    /// @notice Sends the requested refund (capped by what is still unused) to the payer.
    function refund(bytes20 account) external {
        Account storage a = accounts[account];
        if (msg.sender != a.payer) revert NotPayer();
        if (a.refundAt == 0) revert NoRefund();
        if (block.timestamp < a.refundAt) revert TooEarly();
        uint256 amt = a.refundAmount > a.balance ? a.balance : a.refundAmount;
        a.refundAt = 0; a.refundAmount = 0;
        a.balance -= uint128(amt);
        totalBalance -= amt;
        _call(abi.encodeCall(IERC20.transfer, (msg.sender, amt)));
        emit Refund(account, msg.sender, amt);
    }

    /// @notice Hands refund rights to another address.
    function setPayer(bytes20 account, address next) external {
        Account storage a = accounts[account];
        if (msg.sender != a.payer) revert NotPayer();
        if (next == address(0)) revert ZeroAddress();
        emit PayerChanged(account, a.payer, next);
        a.payer = next;
    }

    // ---------- node ----------

    /// @notice Charges compute that already ran. `usage` is the hash of the signed receipts being settled.
    function settle(bytes20 account, uint256 amount, bytes32 usage) public {
        if (msg.sender != node) revert NotNode();
        if (amount == 0) revert ZeroAmount();
        Account storage a = accounts[account];
        if (amount > a.balance) revert OverBalance();
        uint64 today = uint64(block.timestamp / 1 days);
        if (a.day != today) { a.day = today; a.settledToday = 0; }
        if (a.settledToday + amount > dailyCap) revert OverDailyCap();
        a.settledToday += uint128(amount);
        a.balance -= uint128(amount);
        totalBalance -= amount;
        uint256 toT = amount * treasuryBps / 10_000;
        uint256 toB = amount - toT;
        totalSettled += amount; totalToBuyback += toB;
        if (toT > 0) _call(abi.encodeCall(IERC20.transfer, (treasury, toT)));
        if (toB > 0) _call(abi.encodeCall(IERC20.transfer, (buyback, toB)));
        emit Settle(account, amount, toT, toB, usage);
    }

    function settleMany(bytes20[] calldata accts, uint256[] calldata amounts, bytes32[] calldata usage) external {
        for (uint256 i; i < accts.length; i++) settle(accts[i], amounts[i], usage[i]);
    }

    // ---------- admin (cannot touch balances) ----------

    function proposeNode(address next) external {
        if (msg.sender != admin) revert NotAdmin();
        if (next == address(0)) revert ZeroAddress();
        pendingNode = next; pendingNodeAt = uint64(block.timestamp) + NODE_DELAY;
        emit NodeProposed(next, pendingNodeAt);
    }

    function acceptNode() external {
        if (msg.sender != admin) revert NotAdmin();
        if (pendingNode == address(0)) revert ZeroAddress();
        if (block.timestamp < pendingNodeAt) revert TooEarly();
        emit NodeChanged(node, pendingNode);
        node = pendingNode; pendingNode = address(0); pendingNodeAt = 0;
    }

    function setWallets(address treasury_, address buyback_) external {
        if (msg.sender != admin) revert NotAdmin();
        if (treasury_ == address(0) || buyback_ == address(0)) revert ZeroAddress();
        treasury = treasury_; buyback = buyback_;
        emit Wallets(treasury_, buyback_);
    }

    function setAdmin(address next) external {
        if (msg.sender != admin) revert NotAdmin();
        if (next == address(0)) revert ZeroAddress();
        emit AdminChanged(admin, next);
        admin = next;
    }

    /// @dev Works with tokens that return a bool and with those that return nothing.
    function _call(bytes memory data) private {
        (bool ok, bytes memory ret) = address(token).call(data);
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
    }
}
