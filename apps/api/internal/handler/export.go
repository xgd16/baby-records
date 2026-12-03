package handler

// 下面列出的导出类型/变量/常量都是内部标识符的转发，供 apps/api/tests 跨包测试使用。
// 测试套件统一放在 apps/api/tests，这里不改变任何业务实现。
type (
	ComparisonMetric   = comparisonMetric
	EntryUpdateRequest = entryUpdateRequest
	FamilySettings     = familySettings
	FeedingInterval    = feedingInterval
	FeedingPrediction  = feedingPrediction
	MedicationItem     = medicationItem
	MedicationOption   = medicationOption
	NightSleep         = nightSleep
	PhotoFormat        = photoFormat
	RecorderItem       = recorderItem
	ReportCounter      = reportCounter
	ReportDay          = reportDay
	ReportsResponse    = reportsResponse
	TrashedEntry       = trashedEntry
)

// SettingBreastfeedPrediction 转发内部设置键，供跨包测试使用。
const SettingBreastfeedPrediction = settingBreastfeedPrediction

var (
	ClockMean                = clockMean
	CircularHourDistance     = circularHourDistance
	CountNightWakings        = countNightWakings
	DetectPhotoFormat        = detectPhotoFormat
	EstimateBreastfeedAmount = estimateBreastfeedAmount
	IntervalBucketKey        = intervalBucketKey
	MeasurementError         = measurementError
	NormalizeFeedingGap      = normalizeFeedingGap
	PhotoContentType         = photoContentType
	PredictNextFeeding       = predictNextFeeding
)
