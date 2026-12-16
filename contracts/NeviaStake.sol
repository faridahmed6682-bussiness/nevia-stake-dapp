// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title NeviaStake — TESTNET ONLY staking demo.
/// @notice Free test tokens only. No real money, no guaranteed reward.
/// Deploy on BSC Testnet (chain 97) or Sepolia. Never deploy this
/// demo contract to mainnet with real funds.
contract NeviaTestToken {
    string public name = "Nevia Test Token";
    string public symbol = "NVTT";
    uint8 public decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => uint256) public lastClaim;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    /// Free faucet: 100 NVTT once per day per wallet (testnet only).
    function claim() external {
        require(block.timestamp >= lastClaim[msg.sender] + 1 days, "claim once per day");
        lastClaim[msg.sender] = block.timestamp;
        uint256 amount = 100 ether;
        totalSupply += amount;
        balanceOf[msg.sender] += amount;
        emit Transfer(address(0), msg.sender, amount);
    }

    function approve(address spender, uint256 value) external returns (bool) {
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
    NeviaTestToken public token;
    uint256 public rewardRatePerSecond; // NVTT wei per second per staked wei, scaled 1e18
    uint256 public totalStaked;
    mapping(address => uint256) public staked;
    mapping(address => uint256) public rewardDebt;
    mapping(address => uint256) public pendingReward;
    mapping(address => uint256) public lastUpdate;

    event Staked(address indexed user, uint256 amount);
    event Unstaked(address indexed user, uint256 amount);
    event RewardClaimed(address indexed user, uint256 amount);

    constructor(address tokenAddress, uint256 aprPercent) {
        require(tokenAddress != address(0), "token");
        token = NeviaTestToken(tokenAddress);
        // e.g. aprPercent = 20 => 20% APR demo rate
        rewardRatePerSecond = (aprPercent * 1e18) / 100 / 365 days;
    }

    function _accrue(address user) internal {
        uint256 amount = staked[user];
        uint256 elapsed = block.timestamp - lastUpdate[user];
        if (amount > 0 && elapsed > 0) {
            pendingReward[user] += (amount * rewardRatePerSecond * elapsed) / 1e18;
        }
        lastUpdate[user] = block.timestamp;
    }

    function stake(uint256 amount) external {
        require(amount > 0, "amount");
        _accrue(msg.sender);
        require(token.transferFrom(msg.sender, address(this), amount), "transfer");
        staked[msg.sender] += amount;
        totalStaked += amount;
        emit Staked(msg.sender, amount);
    }

    function unstake(uint256 amount) external {
        require(amount > 0 && staked[msg.sender] >= amount, "staked");
        _accrue(msg.sender);
        staked[msg.sender] -= amount;
        totalStaked -= amount;
        require(token.transfer(msg.sender, amount), "transfer");
        emit Unstaked(msg.sender, amount);
    }

    /// Reward is minted as free test token via faucet-style mint path:
    /// staking contract must hold a reward reserve funded by deployer claims.
    function claimReward() external {
        _accrue(msg.sender);
        uint256 reward = pendingReward[msg.sender];
        require(reward > 0, "no reward");
        require(token.balanceOf(address(this)) >= totalStaked + reward, "reward reserve empty");
        pendingReward[msg.sender] = 0;
        require(token.transfer(msg.sender, reward), "transfer");
        emit RewardClaimed(msg.sender, reward);
    }

    function earned(address user) external view returns (uint256) {
        uint256 amount = staked[user];
        uint256 elapsed = block.timestamp - lastUpdate[user];
        return pendingReward[user] + (amount * rewardRatePerSecond * elapsed) / 1e18;
    }
}
