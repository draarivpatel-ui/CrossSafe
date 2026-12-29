[out:json][timeout:90];
(
  // crossings and what controls them
  node["highway"="crossing"](around:2000,45.5033621,-122.6069716);
  node["crossing"](around:2000,45.5033621,-122.6069716);
  node["highway"="traffic_signals"](around:2000,45.5033621,-122.6069716);
  node["highway"="stop"](around:2000,45.5033621,-122.6069716);
  node["kerb"](around:2000,45.5033621,-122.6069716);
  // walking network: separately mapped sidewalks, footways, paths, crossings drawn as ways
  way["highway"~"^(footway|path|pedestrian|steps|cycleway)$"](around:2000,45.5033621,-122.6069716);
  // roads, with any sidewalk=* tag (both/left/right/separate/no) so "no sidewalk" can be scored
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](around:2000,45.5033621,-122.6069716);
  // the school itself (to cross-check the NCES point and get its footprint/entrances)
  nwr["amenity"="school"](around:300,45.5033621,-122.6069716);
);
out body geom;
