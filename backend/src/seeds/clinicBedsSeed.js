import ClinicRoom from '../models/ClinicRoom.js';
import ClinicBed from '../models/ClinicBed.js';
import { BED_STATUSES } from '../config/constants.js';

const DEFAULT_ROOMS = [
  {
    roomNumber: 'R101',
    name: 'Observation Room 1',
    wardType: 'OBSERVATION',
    floor: 'Ground Floor',
    description: 'Short-stay clinical observation and IV hydration room',
    beds: ['B1', 'B2'],
  },
  {
    roomNumber: 'R102',
    name: 'General Recovery Ward',
    wardType: 'GENERAL',
    floor: 'Ground Floor',
    description: 'General inpatient recovery ward for multi-day care',
    beds: ['B1', 'B2', 'B3'],
  },
  {
    roomNumber: 'R103',
    name: 'Private Recovery Suite',
    wardType: 'PRIVATE',
    floor: 'First Floor',
    description: 'Private inpatient recovery room',
    beds: ['B1'],
  },
];

export const seedDefaultClinicRoomsAndBeds = async () => {
  const existingRoomCount = await ClinicRoom.countDocuments();
  if (existingRoomCount > 0) {
    return { seededRooms: 0, seededBeds: 0 };
  }

  let seededRooms = 0;
  let seededBeds = 0;

  for (const roomDef of DEFAULT_ROOMS) {
    const room = await ClinicRoom.create({
      roomNumber: roomDef.roomNumber,
      name: roomDef.name,
      wardType: roomDef.wardType,
      floor: roomDef.floor,
      description: roomDef.description,
      isActive: true,
    });
    seededRooms += 1;

    for (const bedNo of roomDef.beds) {
      await ClinicBed.create({
        roomId: room._id,
        bedNumber: bedNo,
        code: `${roomDef.roomNumber}-${bedNo}`,
        status: BED_STATUSES.AVAILABLE,
        isActive: true,
      });
      seededBeds += 1;
    }
  }

  return { seededRooms, seededBeds };
};
