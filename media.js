// Naming, playback planning and ffmpeg arguments.
const names = new Intl.DisplayNames('en', { type: 'language', fallback: 'none' });
function cleanTitle(file) {
  let s = file.replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ').trim();
  const ep = /\bS(\d{1,2})\s?E(\d{1,3})\b/i.exec(s);
  const cut = s.search(/[\s([]+(?:(?:19|20)\d\d\b(?=.)|S\d{1,2}\s?E\d{1,3}\b|(?:480|720|1080|2160)p\b|4K\b|WEB[- ]?(?:DL|Rip)\b|BluRay\b|x26[45]\b)/i);
  if (cut > 0) s = s.slice(0, cut);
  return { title: s.replace(/[\s([-]+$/, '') || file, detail: ep ? `Season ${+ep[1]}, episode ${+ep[2]}` : '' };
}
function trackName(t, i) {
  let n; try { n = t.lang && t.lang !== 'und' && names.of(t.lang); } catch {}
  return n || t.title || `Track ${i + 1}`;
}
function planFor(probe, phone) {
  const v = probe.streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic && !['png', 'mjpeg', 'gif'].includes(s.codec_name));
  if (!v) throw new Error('One of these files has no video in it.');
  const eight = /^yuvj?420p$/.test(v.pix_fmt), ten = v.pix_fmt === 'yuv420p10le';
  const copy = (v.codec_name === 'h264' && eight) || (v.codec_name === 'hevc' && phone.hevc && (eight || ten)) || (v.codec_name === 'av1' && phone.av1 && (eight || ten));
  const track = s => ({ index: s.index, codec: s.codec_name, profile: s.profile, channels: s.channels, lang: s.tags?.language, title: s.tags?.title });
  return {
    duration: +probe.format.duration || 1, video: v.index, codec: v.codec_name, transcode: !copy, fmp4: copy && v.codec_name !== 'h264',
    hdr: ['smpte2084', 'arib-std-b67'].includes(v.color_transfer),
    audio: probe.streams.filter(s => s.codec_type === 'audio').slice(0, 6).map(track),
    subs: probe.streams.filter(s => s.codec_type === 'subtitle' && ['subrip', 'ass', 'ssa', 'mov_text', 'webvtt'].includes(s.codec_name)).slice(0, 8).map(track)
  };
}
function ffmpegArgs(file, plan, encoder) {
  const a = ['-v', 'error', '-nostdin', '-y', '-progress', 'pipe:1', '-i', file, '-map', `0:${plan.video}`];
  plan.audio.forEach(t => a.push('-map', `0:${t.index}`));
  if (plan.transcode) {
    const tone = plan.hdr ? 'zscale=t=linear:npl=100,format=gbrpf32le,tonemap=hable,zscale=p=bt709:t=bt709:m=bt709:r=tv,' : '';
    a.push('-vf', `scale=-2:'min(1080,trunc(ih/2)*2)',${tone}format=${encoder === 'libx264' ? 'yuv420p' : 'nv12'}`, '-c:v', encoder, '-force_key_frames', 'expr:gte(t,n_forced*6)');
    a.push(...(encoder === 'libx264' ? ['-preset', 'veryfast', '-crf', '21'] : ['-b:v', '8M', '-maxrate', '12M', '-bufsize', '16M']));
  } else {
    a.push('-c:v', 'copy');
    if (plan.codec === 'hevc') a.push('-tag:v', 'hvc1');
  }
  plan.audio.forEach((t, i) => {
    if (t.codec === 'aac' && t.profile === 'LC' && t.channels <= 2) a.push(`-c:a:${i}`, 'copy');
    else a.push(`-c:a:${i}`, 'aac', `-ac:a:${i}`, '2', `-b:a:${i}`, '192k');
  });
  const map = ['v:0' + (plan.audio.length ? ',agroup:aud' : ''), ...plan.audio.map((t, i) => `a:${i},agroup:aud` + (/^[a-z]{2,3}$/.test(t.lang || '') ? `,language:${t.lang}` : '') + (i ? '' : ',default:yes'))];
  a.push('-f', 'hls', '-hls_time', '6', '-hls_playlist_type', 'event', '-hls_flags', 'independent_segments+temp_file', '-hls_segment_type', plan.fmp4 ? 'fmp4' : 'mpegts');
  if (plan.fmp4) a.push('-hls_fmp4_init_filename', 'init_%v.mp4');
  a.push('-master_pl_name', 'master.m3u8', '-var_stream_map', map.join(' '), '-hls_segment_filename', `s%v_%05d.${plan.fmp4 ? 'm4s' : 'ts'}`, 'v%v.m3u8');
  plan.subs.forEach((t, i) => a.push('-map', `0:${t.index}`, '-c:s', 'webvtt', '-f', 'webvtt', `sub${i}.vtt`));
  return a;
}
module.exports = { cleanTitle, trackName, planFor, ffmpegArgs };
