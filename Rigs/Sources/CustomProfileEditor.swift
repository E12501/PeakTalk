import SwiftUI

/// Identifies which profile the editor sheet is showing (nil = a new one).
struct CustomProfileEditorTarget: Identifiable {
    let id = UUID()
    let profile: CustomProfile?
}

struct CustomProfileEditor: View {
    @Environment(\.dismiss) private var dismiss

    @State private var name: String
    @State private var fahrenheit: Double
    @State private var seconds: Double

    private let existingID: UUID?
    private let onSave: (CustomProfile) -> Void
    private let onDelete: () -> Void

    init(profile: CustomProfile?,
         onSave: @escaping (CustomProfile) -> Void,
         onDelete: @escaping () -> Void) {
        _name = State(initialValue: profile?.name ?? "")
        _fahrenheit = State(initialValue: min(profile?.fahrenheit ?? 500, 630))
        _seconds = State(initialValue: profile?.seconds ?? 45)
        existingID = profile?.id
        self.onSave = onSave
        self.onDelete = onDelete
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
            Text(existingID == nil ? "New profile" : "Edit profile")
                .font(Theme.title)
                .foregroundStyle(Theme.text)

            TextField("Name", text: $name)
                .padding(12)
                .background(Theme.raised, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .foregroundStyle(Theme.text)

            adjustRow(
                title: "Temperature",
                value: "\(Int(fahrenheit))°F",
                minus: { fahrenheit = max(350, fahrenheit - 5) },
                plus: { fahrenheit = min(630, fahrenheit + 5) }
            )

            adjustRow(
                title: "Time",
                value: "\(Int(seconds)) s",
                minus: { seconds = max(15, seconds - 5) },
                plus: { seconds = min(180, seconds + 5) }
            )

            HStack(spacing: 12) {
                if existingID != nil {
                    Button("Delete") {
                        onDelete()
                        dismiss()
                    }
                    .foregroundStyle(.red)
                }
                Spacer()
                Button("Cancel") { dismiss() }
                    .foregroundStyle(Theme.dim)
                Button("Save") { save() }
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(Theme.ember)
            }
            }
            .padding(20)
        }
    }

    private func adjustRow(title: String, value: String,
                           minus: @escaping () -> Void,
                           plus: @escaping () -> Void) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(Theme.caption).foregroundStyle(Theme.dim)
                Text(value).font(.system(size: 22, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(Theme.text)
            }
            Spacer()
            Button(action: minus) {
                Image(systemName: "minus")
                    .frame(width: 44, height: 44)
                    .background(Theme.raised, in: Circle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(Theme.text)
            Button(action: plus) {
                Image(systemName: "plus")
                    .frame(width: 44, height: 44)
                    .background(Theme.raised, in: Circle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(Theme.text)
        }
    }

    private func save() {
        let trimmed = name.trimmingCharacters(in: .whitespaces)
        let p = CustomProfile(
            id: existingID ?? UUID(),
            name: trimmed.isEmpty ? "Custom" : trimmed,
            fahrenheit: fahrenheit,
            seconds: seconds
        )
        onSave(p)
        dismiss()
    }
}
