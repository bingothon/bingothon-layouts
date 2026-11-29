import { Configschema } from '../../configschema';
import * as nodecgApiContext from './util/nodecg-api-context';
import { Client, Item } from 'archipelago.js';
import { BingoSlotData, mapReceivedItemName } from './util/archipelagoCommon';
import { HostBingoCell } from 'schemas/hostBingoCell';
import { hostingBingoboardRep } from './util/replicants';

const nodecg = nodecgApiContext.get();
const config = nodecg.bundleConfig as Configschema;
const log = new nodecg.Logger(`${nodecg.bundleName}:hostArchipelago`);

interface ApCell {
    locationName: string;
    checkName: string;
    marked: boolean;
    markedRestream1: boolean;
    markedRestream2: boolean;
}

// we assume that all clients have the same goals

let board: ApCell[][] = [];
let allClientsSetup = false;

function updateHostBoard() {
    if (!allClientsSetup) return;
    hostingBingoboardRep.value = board.map((row) =>
        row.map(
            (cell): HostBingoCell => ({
                description: cell.checkName,
                goal: cell.checkName,
                marked: cell.marked,
                markedRestream1: cell.markedRestream1,
                markedRestream2: cell.markedRestream2
            })
        )
    );
}

async function createClientForSlot(url: string, slot: string, password: string | undefined, setCheckedFn: (cell: ApCell) => void) {
    const client = new Client();
    const slotdata = await client.login<BingoSlotData>(url, slot, 'APBingo', { password: password ?? '', slotData: true });

    await client.package.fetchPackage(['APBingo']);
    const bingoDataPackage = client.package.findPackage('APBingo');
    if (!bingoDataPackage) {
        throw new Error('could not fetch APBingo DataPackage!');
    }

    // Generate column labels (A, B, C, ...)
    const columns: string[] = Array.from({ length: slotdata.boardSize }, (_, i) => String.fromCharCode('A'.charCodeAt(0) + i));

    // Generate row labels (1, 2, 3, ...)
    const rows: string[] = Array.from({ length: slotdata.boardSize }, (_, i) => String(i + 1));

    let goalIndex = 0;
    // only setup board once
    if (!board.length) {
        board = columns.map((colChar) =>
            rows.map((rowChar) => {
                const locationName = `${colChar}${rowChar}`;
                const squareName = slotdata.boardLocations[goalIndex];
                goalIndex++;
                return {
                    locationName,
                    checkName: squareName,
                    marked: false,
                    markedRestream1: false,
                    markedRestream2: false
                };
            })
        );
    }

    // all squares are items sent from other games
    const receiveItems = (items: Item[]) => {
        items.forEach((item) => {
            const mappedItem = mapReceivedItemName(item.name);
            const square = board.flat().find((sq) => sq.locationName === mappedItem);
            if (square) {
                setCheckedFn(square);
            }
        });
        updateHostBoard();
    };

    // listen to when locations are checked
    receiveItems(client.items.received);
    client.items.on('itemsReceived', receiveItems);
    log.info(`connected to client at ${url}`);
}

async function setup() {
    const checkFns = [(cell: ApCell) => (cell.marked = true), (cell: ApCell) => (cell.markedRestream1 = true), (cell: ApCell) => (cell.markedRestream2 = true)];

    let clientIdx = 0;
    for (const client of config.hostArchipelagoConfigs ?? []) {
        await createClientForSlot(client.url, client.slot, client.password, checkFns[clientIdx]);
        clientIdx++;
    }
    allClientsSetup = true;
    updateHostBoard();
}

setup().catch((e) => log.error('error seting up', e));
