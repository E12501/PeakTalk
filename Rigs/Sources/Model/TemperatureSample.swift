import Foundation

struct TemperatureSample: Identifiable, Codable, Equatable, Hashable, Sendable {
    let id: UUID
    let time: Date
    let fahrenheit: Double

    init(id: UUID = UUID(), time: Date, fahrenheit: Double) {
        self.id = id
        self.time = time
        self.fahrenheit = fahrenheit
    }
}
