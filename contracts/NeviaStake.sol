// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title NeviaStake — TESTNET ONLY staking demo.
/// @notice Free test tokens only. No real money, no guaranteed reward.
/// Deploy on BSC Testnet (chain 97). Never deploy this demo contract
/// to mainnet with real funds.
contract NeviaTestToken {
    string public name = "Nevia Test Token";
    string public symbol = "NVTT";
    uint8 public decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => uint256) public lastClaim;

    uint256 public constant CLAIM_AMOUNT = 100 ether;
    uint256 public constant CLAIM_COOLDOWN = 1 days;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event Claimed(address indexed user, uint256 amount);

    /// Free faucet: 100 NVTT once per day per wallet (testnet only).
    function claim() external {
        require(block.timestamp >= lastClaim[msg.sender] + CLAIM_COOLDOWN, "claim once per day");
        lastClaim[msg.sender] = block.timestamp;
        totalSupply += CLAIM_AMOUNT;
        balanceOf[msg.sender] += CLAIM_AMOUNT;
        emit Transfer(address(0), msg.sender, CLAIM_AMOUNT);
        emit Claimed(msg.sender, CLAIM_AMOUNT);
    }

    function nextClaimAt(address user) external view returns (uint256) {
        if (lastClaim[user] == 0) return 0;
        return lastClaim[user] + CLAIM_COOLDOWN;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        require(spender != address(0), "zero spender");
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function increaseAllowance(address spender, uint256 added) external returns (bool) {
        require(spender != address(0), "zero spender");
        uint256 value = allowance[msg.sender][spender] + added;
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function decreaseAllowance(address spender, uint256 subtracted) external returns (bool) {
        uint256 current = allowance[msg.sender][spender];
        require(current >= subtracted, "allowance below zero");
        uint256 value = current - subtracted;
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _move(msg.sender, to, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        require(allowed >= value, "allowance");
        if (allowed != type(uint256).max) allowance[from][msg.sender] = allowed - value;
        _move(from, to, value);
        return true;
    }

    function _move(address from, address to, uint256 value) internal {
        require(to != address(0), "zero address");
        require(balanceOf[from] >= value, "balance");
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }
}

contract NeviaStake {
    NeviaTestToken public immutable token;
    address public owner;
    bool public paused;
    uint256 public immutable aprPercent;
    uint256 public immutable rewardRatePerSecond; // scaled 1e18
    uint256 public totalStaked;
    mapping(address => uint256) public staked;
    mapping(address => uint256) public pendingReward;
    mapping(address => uint256) public lastUpdate;

    uint256 private _lock = 1;

    event Staked(address indexed user, uint256 amount);
    event Unstaked(address indexed user, uint256 amount);
    event RewardClaimed(address indexed user, uint256 amount);
    event ReserveFunded(address indexed from, uint256 amount);
    event PausedSet(bool paused);
    event OwnershipTransferred(address indexed from, address indexed to);

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    modifier nonReentrant() {
        require(_lock == 1, "reentrant");
        _lock = 2;
        _;
        _lock = 1;
    }

    constructor(address tokenAddress, uint256 aprPercent_) {
        require(tokenAddress != address(0), "token");
        require(aprPercent_ > 0 && aprPercent_ <= 100, "apr 1-100");
        token = NeviaTestToken(tokenAddress);
        owner = msg.sender;
        aprPercent = aprPercent_;
        // e.g. aprPercent = 20 => 20% APR demo rate in test tokens
        rewardRatePerSecond = (aprPercent_ * 1e18) / 100 / 365 days;
    }

    /// Pause blocks new stakes and reward claims only.
    /// Unstake is NEVER paused — users can always withdraw principal.
    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedSet(paused_);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "zero owner");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    /// Reward reserve = contract balance above staked principal.
    /// Principal can never be paid out as someone else's reward.
    function rewardReserve() public view returns (uint256) {
        uint256 bal = token.balanceOf(address(this));
        return bal > totalStaked ? bal - totalStaked : 0;
    }

    /// Anyone may fund the reward reserve (approve first).
    function fundReserve(uint256 amount) external nonReentrant {
        require(amount > 0, "amount");
        require(token.transferFrom(msg.sender, address(this), amount), "transfer");
        emit ReserveFunded(msg.sender, amount);
    }

    function _accrue(address user) internal {
        uint256 amount = staked[user];
        uint256 last = lastUpdate[user];
        if (amount > 0 && last > 0 && block.timestamp > last) {
            pendingReward[user] += (amount * rewardRatePerSecond * (block.timestamp - last)) / 1e18;
        }
        lastUpdate[user] = block.timestamp;
    }

    function stake(uint256 amount) external nonReentrant {
        require(!paused, "paused");
        require(amount > 0, "amount");
        _accrue(msg.sender);
        require(token.transferFrom(msg.sender, address(this), amount), "transfer");
        staked[msg.sender] += amount;
        totalStaked += amount;
        emit Staked(msg.sender, amount);
    }

    function unstake(uint256 amount) external nonReentrant {
        require(amount > 0 && staked[msg.sender] >= amount, "staked");
        _accrue(msg.sender);
        staked[msg.sender] -= amount;
        totalStaked -= amount;
        require(token.transfer(msg.sender, amount), "transfer");
        emit Unstaked(msg.sender, amount);
    }

    /// Pays min(earned, reserve): partial claim if reserve is short,
    /// remainder stays pending. Principal is never touched.
    function claimReward() external nonReentrant {
        require(!paused, "paused");
        _accrue(msg.sender);
        uint256 reward = pendingReward[msg.sender];
        require(reward > 0, "no reward");
        uint256 reserve = rewardReserve();
        require(reserve > 0, "reward reserve empty");
        uint256 pay = reward < reserve ? reward : reserve;
        pendingReward[msg.sender] = reward - pay;
        require(token.transfer(msg.sender, pay), "transfer");
        emit RewardClaimed(msg.sender, pay);
    }

    function earned(address user) external view returns (uint256) {
        uint256 amount = staked[user];
        uint256 last = lastUpdate[user];
        uint256 extra = 0;
        if (amount > 0 && last > 0 && block.timestamp > last) {
            extra = (amount * rewardRatePerSecond * (block.timestamp - last)) / 1e18;
        }
        return pendingReward[user] + extra;
    }
}
