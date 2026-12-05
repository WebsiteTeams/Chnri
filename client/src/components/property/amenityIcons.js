import {
  Check, Elevator, Bolt, Car, Shield, Camera, Dumbbell, Waves, Ball, Building, Tree, Flame, Droplet, Phone,
  FireSafety, Filter, Bed, Wifi, Run, Dice,
} from '../Icons.jsx';

// One glyph per amenity in AMENITY_LIST (utils/format.js).
const ICONS = {
  'Lift': Elevator,
  'Power Backup': Bolt,
  'Covered Parking': Car,
  'Security': Shield,
  'CCTV': Camera,
  'Gym': Dumbbell,
  'Swimming Pool': Waves,
  "Children's Play Area": Ball,
  'Clubhouse': Building,
  'Park': Tree,
  'Gas Pipeline': Flame,
  'Rain Water Harvesting': Droplet,
  'Intercom': Phone,
  'Fire Safety': FireSafety,
  'Visitor Parking': Car,
  'Water Purifier': Filter,
  'Servant Room': Bed,
  'Wi-Fi': Wifi,
  'Jogging Track': Run,
  'Indoor Games': Dice,
};

export const amenityIcon = (name) => ICONS[name] || Check;
