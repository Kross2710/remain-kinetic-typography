// Studio's avc1 output puts the x264 parameter sets in the MP4 sample
// description. The encoder uses global headers with repeat-headers disabled.
// avc3 can change parameter sets in-band and is outside this contract.
const maxAvcConfigBytes = 4096;
const highProfiles = new Set([100, 110, 122, 244]);
const baseProfiles = new Set([66, 77, 88]);
const invalidConfig = () => new Error('The upscaled video has a missing or malformed AVC decoder configuration (avcC).');
const unsupportedSps = () => new Error('The upscaled video has an unsupported H.264 SPS.');

function readAvcConfig({codec_tag_string, extradata, extradata_size}) {
  if (codec_tag_string !== 'avc1') throw new Error('The upscaled video must use an avc1 sample entry.');
  if (!Number.isInteger(extradata_size) || extradata_size < 7 ||
    extradata_size > maxAvcConfigBytes || typeof extradata !== 'string') throw invalidConfig();

  // ffprobe -show_data emits "offset: grouped hex  printable text" on each line.
  const config = Buffer.alloc(extradata_size);
  let offset = 0;
  for (const line of extradata.trim().split('\n')) {
    if (!/^[0-9a-f]{8}: /i.test(line) || Number.parseInt(line.slice(0, 8), 16) !== offset) throw invalidConfig();
    const hex = line.slice(10).split('  ', 1)[0].replaceAll(' ', '');
    if (!/^(?:[0-9a-f]{2})+$/i.test(hex) || offset + hex.length / 2 > config.length) throw invalidConfig();
    offset += config.write(hex, offset, 'hex');
  }
  if (offset !== config.length || config[0] !== 1 || config[4] !== 0xff || (config[5] & 0xe0) !== 0xe0) {
    throw invalidConfig();
  }
  if (!baseProfiles.has(config[1]) && !highProfiles.has(config[1])) throw unsupportedSps();
  return config;
}

function spsBits(nal) {
  // Strip the NAL header and emulation-prevention bytes before reading RBSP.
  const rbsp = Buffer.alloc(nal.length - 1);
  let length = 0;
  let zeros = 0;
  for (let index = 1; index < nal.length; index++) {
    const byte = nal[index];
    if (zeros === 2 && byte <= 3) {
      if (byte !== 3 || index + 1 === nal.length || nal[index + 1] > 3) throw invalidConfig();
      zeros = 0;
      continue;
    }
    rbsp[length++] = byte;
    zeros = byte === 0 ? zeros + 1 : 0;
  }

  let position = 0;
  const bits = (width = 1) => {
    if (position + width > length * 8) throw invalidConfig();
    let value = 0;
    const end = position + width;
    for (; position < end; position++) {
      value = value * 2 + ((rbsp[position >> 3] >> (7 - (position & 7))) & 1);
    }
    return value;
  };
  const ue = () => {
    let prefix = 0;
    while (!bits()) {
      if (++prefix > 31) throw invalidConfig();
    }
    return 2 ** prefix - 1 + bits(prefix);
  };
  return {bits, ue};
}

// Read the sequence header through the color description in the VUI. Keep
// this scoped to 8-bit 4:2:0 x264 headers, without optional scaling matrices
// or POC type 1, which Studio's encoder settings do not produce.
function validateSpsColor(nal) {
  const {bits, ue} = spsBits(nal);
  const profile = bits(8);
  bits(16); // profile constraints and level
  if (ue() > 31) throw invalidConfig(); // seq_parameter_set_id
  if (highProfiles.has(profile)) {
    if (ue() !== 1 || ue() !== 0 || ue() !== 0) throw unsupportedSps();
    bits(); // qpprime_y_zero_transform_bypass_flag
    if (bits()) throw unsupportedSps(); // seq_scaling_matrix_present_flag
  } else if (!baseProfiles.has(profile)) {
    throw unsupportedSps();
  }
  ue(); // log2_max_frame_num_minus4
  const pictureOrderType = ue();
  if (pictureOrderType === 0) ue(); // log2_max_pic_order_cnt_lsb_minus4
  else if (pictureOrderType !== 2) throw unsupportedSps();
  ue(); // max_num_ref_frames
  bits(); // gaps_in_frame_num_value_allowed_flag
  ue(); // pic_width_in_mbs_minus1
  ue(); // pic_height_in_map_units_minus1
  if (!bits()) bits(); // frame_mbs_only_flag and mb_adaptive_frame_field_flag
  bits(); // direct_8x8_inference_flag
  if (bits()) {
    for (let coordinate = 0; coordinate < 4; coordinate++) ue(); // frame crop offsets
  }

  const missingColor = () => new Error('The H.264 SPS must explicitly declare limited-range BT.709 color.');
  if (!bits()) throw missingColor(); // vui_parameters_present_flag
  if (bits() && bits(8) === 255) bits(32); // extended sample aspect ratio
  if (bits()) bits(); // overscan_info_present_flag and overscan_appropriate_flag
  if (!bits()) throw missingColor(); // video_signal_type_present_flag
  bits(3); // video_format
  if (bits()) throw new Error('The H.264 SPS must declare limited-range video.');
  if (!bits()) throw missingColor(); // colour_description_present_flag
  for (const label of ['color primaries', 'transfer characteristic', 'color matrix']) {
    if (bits(8) !== 1) throw new Error(`The H.264 SPS has the wrong ${label}; the master contract requires bt709.`);
  }
}

export function assertMasterAvcConfig(video) {
  const config = readAvcConfig(video);
  let offset = 6;
  const readNals = (count, type, visit) => {
    if (!count) throw invalidConfig();
    for (let index = 0; index < count; index++) {
      if (offset + 2 > config.length) throw invalidConfig();
      const bytes = config.readUInt16BE(offset);
      offset += 2;
      if (bytes < 2 || offset + bytes > config.length || (config[offset] & 0x9f) !== type) throw invalidConfig();
      visit?.(config.subarray(offset, offset + bytes));
      offset += bytes;
    }
  };
  readNals(config[5] & 0x1f, 7, validateSpsColor);
  readNals(config[offset++], 8);
  // Some muxers append the high-profile extension. Studio uses 4:2:0, 8-bit
  // samples and no SPS extensions. The four bytes include the reserved bits.
  if (offset !== config.length && (!highProfiles.has(config[1]) ||
    !config.subarray(offset).equals(Buffer.from([0xfd, 0xf8, 0xf8, 0])))) throw invalidConfig();
}
