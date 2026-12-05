"use strict";
/*
 * Progress Quest version 6.4
 * Copyright (c) 2022 Eric Fredricksen
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.levelUpTime = levelUpTime;
exports.advanceCharacter = advanceCharacter;
const GameData_1 = require("./GameData");
const Random_1 = require("./Random");
// Preserve the curve currently in DiscordQuest. Upstream pq-web uses 1.15.
const LEVEL_GROWTH = 1.1;
function levelUpTime(level) {
    return Math.round((20 + Math.pow(LEVEL_GROWTH, level)) * 60);
}
/**
 * Advance one character by elapsed milliseconds. This function mutates state.
 * No timers, files, network calls, or real-time clocks are used here.
 * Persist the whole returned state, including seed, when saving later.
 */
function advanceCharacter(state, elapsedMs, options = {}) {
    if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0) {
        throw new RangeError("elapsedMs must be a non-negative safe integer");
    }
    const maxEvents = options.maxEvents ?? 500;
    if (!Number.isSafeInteger(maxEvents) || maxEvents < 0) {
        throw new RangeError("maxEvents must be a non-negative safe integer");
    }
    if (elapsedMs === 0)
        return { state, events: [], droppedEvents: 0 };
    if (!Number.isSafeInteger(state.Traits.Level) || state.Traits.Level < 1) {
        throw new RangeError("Character level must be a positive safe integer");
    }
    if (state.Inventory[0]?.[0] !== "Gold") {
        throw new Error("Inventory must begin with the Gold entry");
    }
    const { position, max } = state.TaskBar;
    if (!Number.isFinite(position) || !Number.isFinite(max) ||
        position < 0 || max < 0 || position > max) {
        throw new RangeError("Invalid current activity progress");
    }
    const engine = new ProgressionEngine(state, maxEvents);
    try {
        engine.advance(elapsedMs);
        engine.refreshSummaries();
        return { state, events: engine.events(), droppedEvents: engine.droppedEvents };
    }
    finally {
        // Every character resumes its own random stream on the next call.
        state.seed = engine.random.getState();
    }
}
/** Instance-local context for one update; it is never stored in a save file. */
class ProgressionEngine {
    state;
    maxEvents;
    random;
    droppedEvents = 0;
    eventBuffer = [];
    nextEventIndex = 0;
    constructor(state, maxEvents) {
        this.state = state;
        this.maxEvents = maxEvents;
        this.random = (0, Random_1.createRandom)("restored-character", state.seed);
        for (const name of ["TaskBar", "ExpBar", "QuestBar", "PlotBar", "EncumBar"]) {
            this.reposition(name, state[name].position);
        }
    }
    advance(elapsedMs) {
        let remainingMs = elapsedMs;
        while (remainingMs > 0) {
            const task = this.state.TaskBar;
            if (this.done(task)) {
                this.completeCurrentActivity();
                continue;
            }
            const step = Math.min(remainingMs, task.max - task.position);
            this.reposition("TaskBar", task.position + step);
            remainingMs -= step;
            // Settle an activity even when it ends exactly at the requested boundary.
            if (this.done(task))
                this.completeCurrentActivity();
        }
    }
    events() {
        if (this.droppedEvents === 0 || this.maxEvents === 0)
            return this.eventBuffer;
        return this.eventBuffer.slice(this.nextEventIndex)
            .concat(this.eventBuffer.slice(0, this.nextEventIndex));
    }
    emit(type, message) {
        const event = { type, message, elapsedSeconds: this.state.elapsed };
        if (this.maxEvents === 0) {
            this.droppedEvents++;
        }
        else if (this.eventBuffer.length < this.maxEvents) {
            this.eventBuffer.push(event);
        }
        else {
            this.eventBuffer[this.nextEventIndex] = event;
            this.nextEventIndex = (this.nextEventIndex + 1) % this.maxEvents;
            this.droppedEvents++;
        }
    }
    done(bar) {
        return bar.position >= bar.max;
    }
    reposition(name, position) {
        const bar = this.state[name];
        bar.position = Math.min(position, bar.max);
        bar.percent = bar.max > 0 ? Math.floor(100 * bar.position / bar.max) : 0;
        bar.remaining = Math.floor(bar.max - bar.position);
        bar.time = roughTime(bar.max - bar.position);
        switch (name) {
            case "ExpBar":
                bar.hint = `${bar.remaining} XP needed for next level`;
                break;
            case "EncumBar":
                bar.hint = `${bar.position}/${bar.max} cubits`;
                break;
            case "PlotBar":
                bar.hint = `${bar.time} remaining`;
                break;
            case "QuestBar":
                bar.hint = `${bar.percent}% complete`;
                break;
            case "TaskBar":
                bar.hint = `${bar.percent}%`;
                break;
        }
    }
    reset(name, max, position = 0) {
        this.state[name].max = max;
        this.reposition(name, position);
    }
    increment(name, amount) {
        this.reposition(name, this.state[name].position + amount);
    }
    setActivity(description, durationMs) {
        if (!Number.isFinite(durationMs) || durationMs <= 0) {
            throw new RangeError("An activity must have a positive finite duration");
        }
        this.state.kill = `${description}...`;
        this.reset("TaskBar", durationMs);
        this.emit("activity-started", this.state.kill);
    }
    /** Mirrors Timer1Timer's completion order, without its browser polling delay. */
    completeCurrentActivity() {
        const state = this.state;
        state.tasks++;
        state.elapsed += Math.floor(state.TaskBar.max / 1000);
        this.emit("activity-completed", state.kill);
        if (state.kill === "Loading....")
            this.reset("TaskBar", 0);
        const gain = state.task.startsWith("kill|");
        const seconds = state.TaskBar.max / 1000;
        if (gain) {
            if (this.done(state.ExpBar))
                this.levelUp();
            else
                this.increment("ExpBar", seconds);
        }
        if (gain && state.act >= 1) {
            if (this.done(state.QuestBar) || state.Quests.length === 0)
                this.completeQuest();
            else
                this.increment("QuestBar", seconds);
        }
        if (gain || state.act === 0) {
            if (this.done(state.PlotBar))
                this.interplotCinematic();
            else
                this.increment("PlotBar", seconds);
        }
        this.startNextActivity();
    }
    /**
     * Mirrors Dequeue: settle loot/trade, then choose a queued or automatic task.
     * Story Q calls also enter here, preserving the original random-draw order.
     */
    startNextActivity() {
        const state = this.state;
        while (this.done(state.TaskBar)) {
            if (field(state.task, 0) === "kill") {
                const drop = field(state.task, 3);
                if (drop === "*")
                    this.awardLoot();
                else if (drop)
                    this.addInventory(`${field(state.task, 1)} ${drop}`.toLowerCase(), 1);
            }
            else if (state.task === "buying") {
                this.addInventory("Gold", -this.equipPrice());
                this.winEquipment();
            }
            else if (state.task === "market" || state.task === "sell") {
                if (state.task === "sell") {
                    const item = state.Inventory[1];
                    if (!item)
                        throw new Error("No inventory item available to sell");
                    let gold = item[1] * state.Traits.Level;
                    if (item[0].includes(" of ")) {
                        gold *= (1 + this.randomLow(10)) * (1 + this.randomLow(state.Traits.Level));
                    }
                    state.Inventory.splice(1, 1);
                    this.addInventory("Gold", gold);
                    this.emit("sale", `Sold ${indefinite(item[0], item[1])} for ${gold} gold`);
                }
                const item = state.Inventory[1];
                if (item) {
                    this.setActivity(`Selling ${indefinite(item[0], item[1])}`, 1000);
                    state.task = "sell";
                    return;
                }
            }
            const old = state.task;
            state.task = "";
            const queued = state.queue.shift();
            if (queued !== undefined) {
                const kind = field(queued, 0);
                const seconds = Number.parseInt(field(queued, 1), 10);
                let description = field(queued, 2);
                if (kind === "plot") {
                    this.completeAct();
                    description = `Loading ${state.bestplot}`;
                }
                else if (kind !== "task") {
                    throw new Error(`Unknown queued activity: ${kind}`);
                }
                this.setActivity(description, seconds * 1000);
            }
            else if (this.done(state.EncumBar)) {
                state.task = "market";
                this.setActivity("Heading to market to sell loot", 4000);
            }
            else if (!old.includes("kill|") && old !== "heading") {
                if (this.inventoryCount("Gold") > this.equipPrice()) {
                    state.task = "buying";
                    this.setActivity("Negotiating purchase of better equipment", 5000);
                }
                else {
                    state.task = "heading";
                    this.setActivity("Heading to the killing fields", 4000);
                }
            }
            else {
                const encounter = this.generateEncounter(state.Traits.Level);
                const duration = Math.floor(6 * encounter.level * 1000 / state.Traits.Level);
                this.setActivity(`Executing ${encounter.description}`, duration);
            }
        }
    }
    equipPrice() {
        const level = this.state.Traits.Level;
        return 5 * level * level + 10 * level + 20;
    }
    inventoryCount(name) {
        return this.state.Inventory.find(item => item[0] === name)?.[1] ?? 0;
    }
    addInventory(name, amount) {
        const item = this.state.Inventory.find(entry => entry[0] === name);
        if (item)
            item[1] += amount;
        else
            this.state.Inventory.push([name, amount]);
        const load = this.state.Inventory.slice(1).reduce((sum, entry) => sum + entry[1], 0);
        this.reposition("EncumBar", load);
        if (amount > 0 && name !== "Gold")
            this.emit("loot", `Gained ${indefinite(name, amount)}`);
    }
    odds(chance, outOf) {
        return this.random.nextInt(outOf) < chance;
    }
    randomLow(below) {
        return Math.min(this.random.nextInt(below), this.random.nextInt(below));
    }
    pick(items) {
        const item = items[this.random.nextInt(items.length)];
        if (item === undefined)
            throw new Error("Cannot select an undefined game-data entry");
        return item;
    }
    pickLow(items) {
        const item = items[this.randomLow(items.length)];
        if (item === undefined)
            throw new Error("Cannot select an undefined game-data entry");
        return item;
    }
    generateName() {
        let result = "";
        for (let i = 0; i < 6; i++) {
            const parts = GameData_1.KParts[i % 3];
            if (!parts)
                throw new Error("Expected three name-part tables");
            result += this.pick(parts);
        }
        return result.charAt(0).toUpperCase() + result.slice(1);
    }
    namedMonster(level) {
        let best = "";
        let bestLevel = 0;
        for (let i = 0; i < 5; i++) {
            const monster = this.pick(GameData_1.K.Monsters);
            const candidateLevel = rating(monster);
            if (!best || Math.abs(level - candidateLevel) < Math.abs(level - bestLevel)) {
                best = field(monster, 0);
                bestLevel = candidateLevel;
            }
        }
        return `${this.generateName()} the ${best}`;
    }
    impressiveGuy() {
        if (this.random.nextInt(2)) {
            return `the ${this.pick(GameData_1.K.ImpressiveTitles)} of the ${plural(field(this.pick(GameData_1.K.Races), 0))}`;
        }
        return `${this.pick(GameData_1.K.ImpressiveTitles)} ${this.generateName()} of ${this.generateName()}`;
    }
    generateEncounter(level) {
        let definiteName = false;
        for (let i = level; i >= 1; i--) {
            if (this.odds(2, 5))
                level += this.random.nextInt(2) * 2 - 1;
        }
        level = Math.max(level, 1);
        let monster;
        let monsterLevel;
        if (this.odds(1, 25)) {
            monster = ` ${field(this.pick(GameData_1.K.Races), 0)}`;
            if (this.odds(1, 2))
                monster = `passing${monster} ${field(this.pick(GameData_1.K.Klasses), 0)}`;
            else {
                monster = `${this.pickLow(GameData_1.K.Titles)} ${this.generateName()} the${monster}`;
                definiteName = true;
            }
            monsterLevel = level;
            monster += `|${level}|*`;
        }
        else if (this.state.questmonster && this.odds(1, 4)) {
            const index = this.state.questmonsterindex;
            const questMonster = index === undefined ? undefined : GameData_1.K.Monsters[index];
            if (!questMonster)
                throw new Error("Missing quest monster definition");
            monster = questMonster;
            monsterLevel = rating(monster);
        }
        else {
            monster = this.pick(GameData_1.K.Monsters);
            monsterLevel = rating(monster);
            for (let i = 0; i < 5; i++) {
                const candidate = this.pick(GameData_1.K.Monsters);
                const candidateLevel = rating(candidate);
                if (Math.abs(level - candidateLevel) < Math.abs(level - monsterLevel)) {
                    monster = candidate;
                    monsterLevel = candidateLevel;
                }
            }
        }
        let description = field(monster, 0);
        this.state.task = `kill|${monster}`;
        let quantity = 1;
        if (level - monsterLevel > 10) {
            quantity = Math.max(1, Math.floor((level + this.random.nextInt(Math.max(monsterLevel, 1))) /
                Math.max(monsterLevel, 1)));
            level = Math.floor(level / quantity);
        }
        const difference = level - monsterLevel;
        if (difference <= -10)
            description = `imaginary ${description}`;
        else if (difference < -5) {
            const severity = 5 - this.random.nextInt(11 + difference);
            description = sick(severity, young(monsterLevel - level - severity, description));
        }
        else if (difference < 0 && this.random.nextInt(2) === 1)
            description = sick(difference, description);
        else if (difference < 0)
            description = young(difference, description);
        else if (difference >= 10)
            description = `messianic ${description}`;
        else if (difference > 5) {
            const severity = 5 - this.random.nextInt(11 - difference);
            description = big(severity, special(difference - severity, description));
        }
        else if (difference > 0 && this.random.nextInt(2) === 1)
            description = big(difference, description);
        else if (difference > 0)
            description = special(difference, description);
        return { description: definiteName ? description : indefinite(description, quantity), level: level * quantity };
    }
    addStat(name, amount) {
        this.state.Stats[name] += amount;
        if (name === "STR") {
            this.reset("EncumBar", this.state.Stats.STR + 10, this.state.EncumBar.position);
        }
        this.emit("stat", `${name} increased by ${amount}`);
    }
    winStat() {
        let stat;
        if (this.odds(1, 2))
            stat = this.pick(GameData_1.K.Stats);
        else {
            const total = GameData_1.K.PrimeStats.reduce((sum, key) => sum + this.state.Stats[key] ** 2, 0);
            let choice = this.random.nextInt(total);
            stat = "STR";
            for (const key of GameData_1.K.PrimeStats) {
                stat = key;
                choice -= this.state.Stats[key] ** 2;
                if (choice < 0)
                    break;
            }
        }
        this.addStat(stat, 1);
    }
    winSpell() {
        const eligible = Math.min(this.state.Stats.WIS + this.state.Traits.Level, GameData_1.K.Spells.length);
        const name = GameData_1.K.Spells[this.randomLow(eligible)];
        if (!name)
            throw new Error("Missing spell definition");
        const existing = this.state.Spells.find(spell => spell[0] === name);
        const rank = toRoman((existing ? fromRoman(existing[1]) : 0) + 1);
        if (existing)
            existing[1] = rank;
        else
            this.state.Spells.push([name, rank]);
        this.emit("spell", `${name} ${rank}`);
    }
    levelUp() {
        this.state.Traits.Level++;
        this.addStat("HP Max", Math.floor(this.state.Stats.CON / 3) + 1 + this.random.nextInt(4));
        this.addStat("MP Max", Math.floor(this.state.Stats.INT / 3) + 1 + this.random.nextInt(4));
        this.winStat();
        this.winStat();
        this.winSpell();
        this.reset("ExpBar", levelUpTime(this.state.Traits.Level));
        this.emit("level-up", `Reached level ${this.state.Traits.Level}`);
    }
    pickNearLevel(items, level) {
        let result = this.pick(items);
        for (let i = 0; i < 5; i++) {
            const candidate = this.pick(items);
            if (Math.abs(level - rating(result)) > Math.abs(level - rating(candidate)))
                result = candidate;
        }
        return result;
    }
    winEquipment() {
        const slotIndex = this.random.nextInt(GameData_1.K.Equips.length);
        const slot = GameData_1.K.Equips[slotIndex];
        if (!slot)
            throw new Error("Missing equipment slot");
        const items = slotIndex === 0 ? GameData_1.K.Weapons : slotIndex === 1 ? GameData_1.K.Shields : GameData_1.K.Armors;
        let modifiers = slotIndex === 0 ? GameData_1.K.OffenseAttrib : GameData_1.K.DefenseAttrib;
        const badModifiers = slotIndex === 0 ? GameData_1.K.OffenseBad : GameData_1.K.DefenseBad;
        const item = this.pickNearLevel(items, this.state.Traits.Level);
        let name = field(item, 0);
        let plus = this.state.Traits.Level - rating(item);
        if (plus < 0)
            modifiers = badModifiers;
        for (let count = 0; count < 2 && plus !== 0; count++) {
            const modifier = this.pick(modifiers);
            const label = field(modifier, 0);
            const value = rating(modifier);
            if (name.includes(label) || Math.abs(plus) < Math.abs(value))
                break;
            name = `${label} ${name}`;
            plus -= value;
        }
        if (plus !== 0)
            name = `${plus > 0 ? "+" : ""}${plus} ${name}`;
        this.state.Equips[slot] = name;
        this.state.bestequip = name + (slotIndex > 1 ? ` ${slot}` : "");
        this.emit("equipment", `${slot}: ${name}`);
    }
    interestingItem() {
        return `${this.pick(GameData_1.K.ItemAttrib)} ${this.pick(GameData_1.K.Specials)}`;
    }
    awardLoot() {
        if (Math.max(250, this.random.nextInt(999)) < this.state.Inventory.length) {
            // The old web implementation read a DOM row here. Use the same saved row.
            this.addInventory(this.pick(this.state.Inventory)[0], 1);
        }
        else {
            this.addInventory(`${this.interestingItem()} of ${this.pick(GameData_1.K.ItemOfs)}`, 1);
        }
    }
    completeQuest() {
        const state = this.state;
        this.reset("QuestBar", 50 + this.random.nextInt(100));
        if (state.Quests.length > 0) {
            this.emit("quest-completed", state.bestquest ?? state.Quests[state.Quests.length - 1] ?? "Quest complete");
            switch (this.random.nextInt(4)) {
                case 0:
                    this.winSpell();
                    break;
                case 1:
                    this.winEquipment();
                    break;
                case 2:
                    this.winStat();
                    break;
                case 3:
                    this.awardLoot();
                    break;
            }
        }
        while (state.Quests.length > 99)
            state.Quests.shift();
        state.questmonster = "";
        let caption;
        switch (this.random.nextInt(5)) {
            case 0: {
                let closestLevel = 0;
                for (let i = 0; i < 4; i++) {
                    const index = this.random.nextInt(GameData_1.K.Monsters.length);
                    const monster = GameData_1.K.Monsters[index];
                    if (!monster)
                        throw new Error("Missing monster definition");
                    const monsterLevel = rating(monster);
                    if (i === 0 || Math.abs(monsterLevel - state.Traits.Level) < Math.abs(closestLevel - state.Traits.Level)) {
                        closestLevel = monsterLevel;
                        state.questmonster = monster;
                        state.questmonsterindex = index;
                    }
                }
                caption = `Exterminate ${definite(field(state.questmonster, 0), 2)}`;
                break;
            }
            case 1:
                caption = `Seek ${definite(this.interestingItem(), 1)}`;
                break;
            case 2:
                caption = `Deliver this ${this.pick(GameData_1.K.BoringItems)}`;
                break;
            case 3:
                caption = `Fetch me ${indefinite(this.pick(GameData_1.K.BoringItems), 1)}`;
                break;
            default: {
                let closestLevel = 0;
                for (let i = 0; i < 2; i++) {
                    const monster = this.pick(GameData_1.K.Monsters);
                    const monsterLevel = rating(monster);
                    if (i === 0 || Math.abs(monsterLevel - state.Traits.Level) < Math.abs(closestLevel - state.Traits.Level)) {
                        closestLevel = monsterLevel;
                        state.questmonster = monster;
                    }
                }
                caption = `Placate ${definite(field(state.questmonster, 0), 2)}`;
                state.questmonster = "";
            }
        }
        state.Quests.push(caption);
        state.bestquest = caption;
        this.emit("quest-started", caption);
    }
    completeAct() {
        this.state.act++;
        this.reset("PlotBar", 3600 * (1 + 5 * this.state.act));
        this.state.bestplot = `Act ${toRoman(this.state.act)}`;
        if (this.state.act > 1) {
            this.awardLoot();
            this.winEquipment();
        }
        this.emit("act-started", this.state.bestplot);
    }
    queueTask(task) {
        this.state.queue.push(task);
        this.startNextActivity();
    }
    interplotCinematic() {
        switch (this.random.nextInt(3)) {
            case 0:
                this.queueTask("task|1|Exhausted, you arrive at a friendly oasis in a hostile land");
                this.queueTask("task|2|You greet old friends and meet new allies");
                this.queueTask("task|2|You are privy to a council of powerful do-gooders");
                this.queueTask("task|1|There is much to be done. You are chosen!");
                break;
            case 1: {
                this.queueTask("task|1|Your quarry is in sight, but a mighty enemy bars your path!");
                const nemesis = this.namedMonster(this.state.Traits.Level + 3);
                this.queueTask(`task|4|A desperate struggle commences with ${nemesis}`);
                let sequence = this.random.nextInt(3);
                // The original rerolls this loop's bound on each condition evaluation.
                for (let i = 1; i <= this.random.nextInt(this.state.act + 2); i++) {
                    sequence += 1 + this.random.nextInt(2);
                    switch (sequence % 3) {
                        case 0:
                            this.queueTask(`task|2|Locked in grim combat with ${nemesis}`);
                            break;
                        case 1:
                            this.queueTask(`task|2|${nemesis} seems to have the upper hand`);
                            break;
                        case 2:
                            this.queueTask("task|2|You seem to gain the advantage over " + nemesis);
                            break;
                    }
                }
                this.queueTask(`task|3|Victory! ${nemesis} is slain! Exhausted, you lose consciousness`);
                this.queueTask("task|2|You awake in a friendly place, but the road awaits");
                break;
            }
            case 2: {
                const patron = this.impressiveGuy();
                this.queueTask(`task|2|Oh sweet relief! You've reached the kind protection of ${patron}`);
                this.queueTask(`task|3|There is rejoicing, and an unnerving encounter with ${patron} in private`);
                this.queueTask(`task|2|You forget your ${this.pick(GameData_1.K.BoringItems)} and go back to get it`);
                this.queueTask("task|2|What's this!? You overhear something shocking!");
                this.queueTask(`task|2|Could ${patron} be a dirty double-dealer?`);
                this.queueTask("task|3|Who can possibly be trusted with this news!? -- Oh yes, of course");
            }
        }
        this.queueTask("plot|1|Loading");
    }
    refreshSummaries() {
        let best = GameData_1.K.PrimeStats[0];
        if (!best)
            throw new Error("Missing primary stat definitions");
        for (const key of GameData_1.K.PrimeStats) {
            if (this.state.Stats[key] > this.state.Stats[best])
                best = key;
        }
        this.state.beststat = `${best} ${this.state.Stats[best]}`;
        let bestSpell = "";
        let bestScore = -1;
        for (let i = 0; i < this.state.Spells.length; i++) {
            const spell = this.state.Spells[i];
            if (!spell)
                continue;
            const score = (i + 1) * fromRoman(spell[1]);
            if (score > bestScore) {
                bestScore = score;
                bestSpell = `${spell[0]} ${spell[1]}`;
            }
        }
        this.state.bestspell = bestSpell;
    }
}
function field(value, index) {
    return value.split("|")[index] ?? "";
}
function rating(value) {
    const result = Number.parseInt(field(value, 1), 10);
    if (!Number.isFinite(result))
        throw new Error(`Invalid rated game-data entry: ${value}`);
    return result;
}
function plural(value) {
    if (value.endsWith("y"))
        return value.slice(0, -1) + "ies";
    if (value.endsWith("us"))
        return value.slice(0, -2) + "i";
    if (["ch", "x", "s", "sh"].some(ending => value.endsWith(ending)))
        return value + "es";
    if (value.endsWith("f"))
        return value.slice(0, -1) + "ves";
    if (value.endsWith("man") || value.endsWith("Man"))
        return value.slice(0, -2) + "en";
    return value + "s";
}
function indefinite(value, quantity) {
    if (quantity !== 1)
        return `${quantity} ${plural(value)}`;
    return `${"AEIOUÜaeiouü".includes(value.charAt(0)) ? "an" : "a"} ${value}`;
}
function definite(value, quantity) {
    return `the ${quantity > 1 ? plural(value) : value}`;
}
function prefix(parts, magnitude, value, separator = " ") {
    const part = parts[Math.abs(magnitude) - 1];
    return part === undefined ? value : part + separator + value;
}
function sick(magnitude, value) {
    return prefix(["dead", "comatose", "crippled", "sick", "undernourished"], 6 - Math.abs(magnitude), value);
}
function young(magnitude, value) {
    return prefix(["foetal", "baby", "preadolescent", "teenage", "underage"], 6 - Math.abs(magnitude), value);
}
function big(magnitude, value) {
    return prefix(["greater", "massive", "enormous", "giant", "titanic"], magnitude, value);
}
function special(magnitude, value) {
    return value.includes(" ")
        ? prefix(["veteran", "cursed", "warrior", "undead", "demon"], magnitude, value)
        : prefix(["Battle-", "cursed ", "Were-", "undead ", "demon "], magnitude, value, "");
}
const ROMAN_VALUES = [
    [10000, "T"], [9000, "MT"], [5000, "A"], [4000, "MA"], [1000, "M"],
    [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
    [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
];
function toRoman(value) {
    if (value === 0)
        return "N";
    let result = value < 0 ? "-" : "";
    value = Math.abs(value);
    for (const [amount, symbol] of ROMAN_VALUES) {
        while (value >= amount) {
            result += symbol;
            value -= amount;
        }
    }
    return result;
}
function fromRoman(value) {
    let remaining = value.toUpperCase();
    let result = 0;
    for (const [amount, symbol] of ROMAN_VALUES) {
        while (remaining.startsWith(symbol)) {
            result += amount;
            remaining = remaining.slice(symbol.length);
        }
    }
    return result;
}
function roughTime(seconds) {
    if (seconds < 120)
        return `${Math.floor(seconds)} seconds`;
    if (seconds < 7200)
        return `${Math.floor(seconds / 60)} minutes`;
    if (seconds < 172800)
        return `${Math.floor(seconds / 3600)} hours`;
    if (seconds < 5184000)
        return `${Math.floor(seconds / 86400)} days`;
    if (seconds < 62208000)
        return `${Math.floor(seconds / 2592000)} months`;
    return `${Math.floor(seconds / 31104000)} years`;
}
