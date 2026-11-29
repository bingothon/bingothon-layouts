export type HintData = {
    itemName: string;
    name: string;
    id: number;
    player: number;
};

export type BingoSlotData = {
    requiredBingoCount: number;
    boardLocations: string[]; // Location description for each square
    boardSize: number;
    fogOfWar: boolean;
    startSquare: string;
    autoHints: boolean;
    hintData: HintData[];
    additionalBingos: string[];
    minigameMania?: boolean;
    deathLink?: boolean;
};

export function mapReceivedItemName(itemName: string): string {
    const match = itemName.match(/^Free Square: ([A-Z]+\d+)$/);
    return match ? match[1] : itemName;
}
