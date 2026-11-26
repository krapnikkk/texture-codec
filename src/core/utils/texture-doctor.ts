export {
  TEXTURE_DOCTOR_ACCEPT,
  type TextureDoctorChannelStats,
  type TextureDoctorCompatibilityReasonCode,
  type TextureDoctorCompatibilityStatus,
  type TextureDoctorContainerDetails,
  type TextureDoctorDetection,
  type TextureDoctorInputKind,
  type TextureDoctorIssue,
  type TextureDoctorIssueCode,
  type TextureDoctorMetrics,
  type TextureDoctorPlatformCompatibility,
  type TextureDoctorPlatformId,
  type TextureDoctorReport,
  type TextureDoctorSeverity,
  type TextureDoctorSuggestion,
  type TextureDoctorSuggestionCode,
} from './doctor/types';

export {
  detectTextureContainer,
  inspectTextureContainer,
  safeInspectTextureContainer,
} from './doctor/container-inspector';

export {
  buildTextureDoctorSuggestions,
  evaluatePlatformCompatibility,
} from './doctor/compatibility';

export {
  analyzeRgbaChannels,
  buildTextureDoctorReport,
} from './doctor/report-builder';
