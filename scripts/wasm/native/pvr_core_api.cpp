#include "PVRCore/stream/BufferStream.h"
#include "PVRCore/texture/PVRTDecompress.h"
#include "PVRCore/texture/TextureHeader.h"
#include "PVRCore/textureio/TextureReaderPVR.h"
#include "PVRCore/textureio/TextureWriterPVR.h"

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <exception>
#include <limits>
#include <stdexcept>
#include <string>
#include <vector>

namespace {

constexpr std::size_t PVR_HEADER_FIELD_COUNT = 15;
std::string lastError;

enum PvrHeaderField : std::size_t
{
	SourceVersion = 0,
	Flags,
	PixelFormatLow,
	PixelFormatHigh,
	ColorSpace,
	ChannelType,
	Width,
	Height,
	Depth,
	SurfaceCount,
	FaceCount,
	MipLevelCount,
	PlaneCount,
	MetadataByteLength,
	TextureDataByteLength,
};

std::uint64_t checkedMultiply(std::uint64_t left, std::uint64_t right)
{
	if (right != 0 && left > std::numeric_limits<std::uint64_t>::max() / right)
	{
		throw std::overflow_error("PVR texture data size overflow");
	}
	return left * right;
}

std::uint64_t ceilDivide(std::uint32_t value, std::uint32_t divisor)
{
	return value / divisor + (value % divisor == 0 ? 0U : 1U);
}

std::uint32_t getTextureDataByteLength(const pvr::TextureHeader& header)
{
	const std::uint64_t pixelFormat = header.getPixelFormat().getPixelTypeId();
	const std::uint64_t firstAstc = static_cast<std::uint64_t>(pvr::CompressedPixelFormat::ASTC_4x4);
	const std::uint64_t lastAstc = static_cast<std::uint64_t>(pvr::CompressedPixelFormat::ASTC_6x6x6);
	const bool isAstc = pixelFormat >= firstAstc && pixelFormat <= lastAstc;
	const bool isBc6OrBc7 =
		pixelFormat == static_cast<std::uint64_t>(pvr::CompressedPixelFormat::BC6) ||
		pixelFormat == static_cast<std::uint64_t>(pvr::CompressedPixelFormat::BC7);
	if (!isAstc && !isBc6OrBc7)
	{
		return header.getDataSize();
	}

	// Native_SDK R26.1 has two payload-size gaps that do not affect its official
	// PVR header parser: non-power-of-two ASTC footprints use unsigned negation
	// while padding, and BC6/BC7 are absent from its bits-per-pixel/minimum-block
	// switches even though both standard format IDs are defined. Keep official
	// header semantics, but use exact block geometry for the adapter's independent
	// payload-size check.
	std::uint32_t blockWidth = 4;
	std::uint32_t blockHeight = 4;
	std::uint32_t blockDepth = 1;
	if (isAstc)
	{
		header.getMinDimensionsForFormat(blockWidth, blockHeight, blockDepth);
	}
	std::uint64_t byteLength = 0;
	for (std::uint32_t mip = 0; mip < header.getNumMipMapLevels(); ++mip)
	{
		std::uint64_t blockCount = checkedMultiply(
			ceilDivide(header.getWidth(mip), blockWidth),
			ceilDivide(header.getHeight(mip), blockHeight));
		blockCount = checkedMultiply(blockCount, ceilDivide(header.getDepth(mip), blockDepth));
		const std::uint64_t mipByteLength = checkedMultiply(blockCount, 16U);
		if (byteLength > std::numeric_limits<std::uint64_t>::max() - mipByteLength)
		{
			throw std::overflow_error("PVR block-compressed mip data size overflow");
		}
		byteLength += mipByteLength;
	}
	byteLength = checkedMultiply(byteLength, header.getNumArrayMembers());
	byteLength = checkedMultiply(byteLength, header.getNumFaces());
	if (byteLength > std::numeric_limits<std::uint32_t>::max())
	{
		throw std::overflow_error("PVR block-compressed texture data exceeds adapter output range");
	}
	return static_cast<std::uint32_t>(byteLength);
}

bool requiresBcStorageProxy(std::uint64_t pixelFormat)
{
	return pixelFormat == static_cast<std::uint64_t>(pvr::CompressedPixelFormat::BC6) ||
		pixelFormat == static_cast<std::uint64_t>(pvr::CompressedPixelFormat::BC7);
}

} // namespace

extern "C" {

std::size_t tco_pvr_header_field_count() { return PVR_HEADER_FIELD_COUNT; }

const char* tco_pvr_last_error() { return lastError.c_str(); }

int tco_pvr_inspect_header(
	const std::uint8_t* data,
	std::size_t dataSize,
	std::uint32_t* output,
	std::size_t outputCount)
{
	lastError.clear();
	if (!data || dataSize < 44)
	{
		lastError = "PVR input is shorter than the smallest supported header";
		return 1;
	}
	if (!output || outputCount < PVR_HEADER_FIELD_COUNT)
	{
		lastError = "PVR header output buffer is too small";
		return 2;
	}

	try
	{
		pvr::BufferStream stream("memory.pvr", data, dataSize);
		pvr::TextureHeader header;
		const std::uint32_t sourceVersion = pvr::assetReaders::readPVRTextureHeader(stream, header);
		const std::uint64_t pixelFormat = header.getPixelFormat().getPixelTypeId();

		output[SourceVersion] = sourceVersion;
		output[Flags] = header.flags;
		output[PixelFormatLow] = static_cast<std::uint32_t>(pixelFormat);
		output[PixelFormatHigh] = static_cast<std::uint32_t>(pixelFormat >> 32U);
		output[ColorSpace] = static_cast<std::uint32_t>(header.getColorSpace());
		output[ChannelType] = static_cast<std::uint32_t>(header.getChannelType());
		output[Width] = header.getWidth();
		output[Height] = header.getHeight();
		output[Depth] = header.getDepth();
		output[SurfaceCount] = header.getNumArrayMembers();
		output[FaceCount] = header.getNumFaces();
		output[MipLevelCount] = header.getNumMipMapLevels();
		output[PlaneCount] = header.getNumPlanes();
		output[MetadataByteLength] = header.getMetaDataSize();
		output[TextureDataByteLength] = getTextureDataByteLength(header);
		return 0;
	}
	catch (const std::exception& error)
	{
		lastError = error.what();
		return 3;
	}
	catch (...)
	{
		lastError = "Unknown PowerVR SDK exception";
		return 4;
	}
}

int tco_pvr_rewrite(
	const std::uint8_t* data,
	std::size_t dataSize,
	std::uint8_t* output,
	std::size_t outputSize)
{
	lastError.clear();
	if (!data || dataSize < 52)
	{
		lastError = "PVR rewrite input is shorter than the v3 header";
		return 1;
	}
	if (!output || outputSize != dataSize)
	{
		lastError = "PVR rewrite output must match the input byte length";
		return 2;
	}

	try
	{
		pvr::BufferStream headerStream("input-header.pvr", data, dataSize);
		pvr::TextureHeader sourceHeader;
		pvr::assetReaders::readPVRTextureHeader(headerStream, sourceHeader);
		const std::uint64_t sourcePixelFormat = sourceHeader.getPixelFormat().getPixelTypeId();
		const bool useStorageProxy = requiresBcStorageProxy(sourcePixelFormat);
		std::vector<std::uint8_t> compatibleInput;
		const std::uint8_t* readerInput = data;
		if (useStorageProxy)
		{
			// Native_SDK R26.1 defines the standard BC6/BC7 IDs but omits their
			// 4x4/16-byte storage geometry from TextureHeader. Let the official
			// reader/writer allocate and serialize through the byte-equivalent DXT5
			// geometry, then restore the certified original format ID in the output
			// header. Metadata, topology, payload, and all other header fields still
			// pass through the unmodified official PVRCore implementation.
			compatibleInput.assign(data, data + dataSize);
			const std::uint64_t storageProxyFormat =
				static_cast<std::uint64_t>(pvr::CompressedPixelFormat::DXT5);
			std::memcpy(compatibleInput.data() + 8U, &storageProxyFormat, sizeof(storageProxyFormat));
			readerInput = compatibleInput.data();
		}

		pvr::BufferStream inputStream("input.pvr", readerInput, dataSize);
		pvr::Texture texture = pvr::assetReaders::readPVR(inputStream);
		pvr::BufferStream outputStream("output.pvr", output, outputSize);
		pvr::assetWriters::writePVR(texture, outputStream);
		if (outputStream.getPosition() != outputSize)
		{
			throw std::runtime_error("PVR writer produced an unexpected byte count");
		}
		if (useStorageProxy)
		{
			std::memcpy(output + 8U, &sourcePixelFormat, sizeof(sourcePixelFormat));
		}
		return 0;
	}
	catch (const std::exception& error)
	{
		lastError = error.what();
		return 3;
	}
	catch (...)
	{
		lastError = "Unknown PowerVR SDK writer exception";
		return 4;
	}
}

int tco_pvr_create_raw(
	std::uint32_t pixelFormatLow,
	std::uint32_t pixelFormatHigh,
	std::uint32_t colorSpace,
	std::uint32_t channelType,
	std::uint32_t width,
	std::uint32_t height,
	std::uint32_t depth,
	std::uint32_t surfaceCount,
	std::uint32_t faceCount,
	std::uint32_t mipLevelCount,
	std::uint32_t flags,
	const std::uint8_t* data,
	std::size_t dataSize,
	std::uint8_t* output,
	std::size_t outputSize)
{
	lastError.clear();
	if (!data || dataSize == 0 || !output)
	{
		lastError = "PVR raw writer requires non-empty input and output";
		return 1;
	}
	if (width == 0 || height == 0 || depth == 0 || surfaceCount == 0 || faceCount == 0 || mipLevelCount == 0)
	{
		lastError = "PVR raw writer requires non-zero texture dimensions and topology counts";
		return 2;
	}
	if (outputSize != dataSize + 52U)
	{
		lastError = "PVR raw writer output must contain a 52-byte header and the exact texture payload";
		return 3;
	}

	try
	{
		const std::uint64_t pixelFormat =
			static_cast<std::uint64_t>(pixelFormatLow) |
			(static_cast<std::uint64_t>(pixelFormatHigh) << 32U);
		pvr::TextureHeader header(
			pvr::PixelFormat(pixelFormat),
			width,
			height,
			depth,
			mipLevelCount,
			static_cast<pvr::ColorSpace>(colorSpace),
			static_cast<pvr::VariableType>(channelType),
			surfaceCount,
			faceCount,
			flags);
		// Native_SDK R26.1 leaves this public field uninitialized in the
		// parameterized TextureHeader constructor when no metadata is supplied.
		// Explicitly clear it so writer output is deterministic after prior reads.
		header.metaDataSize = 0;
		const std::uint32_t expectedDataSize = getTextureDataByteLength(header);
		if (expectedDataSize != dataSize)
		{
			throw std::runtime_error("PVR raw writer texture payload size mismatch");
		}
		pvr::Texture texture(header, data);
		pvr::BufferStream outputStream("output.pvr", output, outputSize);
		pvr::assetWriters::writePVR(texture, outputStream);
		if (outputStream.getPosition() != outputSize)
		{
			throw std::runtime_error("PVR raw writer produced an unexpected byte count");
		}
		return 0;
	}
	catch (const std::exception& error)
	{
		lastError = error.what();
		return 4;
	}
	catch (...)
	{
		lastError = "Unknown PowerVR SDK raw writer exception";
		return 5;
	}
}

int tco_pvr_decompress_pvrtc(
	const std::uint8_t* data,
	std::size_t dataSize,
	std::uint32_t is2Bpp,
	std::uint32_t width,
	std::uint32_t height,
	std::uint8_t* output,
	std::size_t outputSize)
{
	lastError.clear();
	if (!data || !output || width == 0 || height == 0)
	{
		lastError = "PVRTC decode requires non-empty input, output, width, and height";
		return 1;
	}
	if (is2Bpp > 1)
	{
		lastError = "PVRTC bit-rate selector must be 0 or 1";
		return 2;
	}

	try
	{
		const std::uint64_t physicalWidth = std::max<std::uint32_t>(width, is2Bpp ? 16U : 8U);
		const std::uint64_t physicalHeight = std::max<std::uint32_t>(height, 8U);
		const std::uint64_t expectedInputSize =
			checkedMultiply(physicalWidth, physicalHeight) / (is2Bpp ? 4U : 2U);
		const std::uint64_t expectedOutputSize = checkedMultiply(checkedMultiply(width, height), 4U);
		if (dataSize != expectedInputSize)
		{
			throw std::runtime_error("PVRTC compressed payload size mismatch");
		}
		if (outputSize != expectedOutputSize)
		{
			throw std::runtime_error("PVRTC RGBA output size mismatch");
		}
		const std::uint32_t decodedBytes =
			pvr::PVRTDecompressPVRTC(data, is2Bpp, width, height, output);
		if (decodedBytes != expectedInputSize)
		{
			throw std::runtime_error("PVRTC decoder consumed an unexpected byte count");
		}
		return 0;
	}
	catch (const std::exception& error)
	{
		lastError = error.what();
		return 3;
	}
	catch (...)
	{
		lastError = "Unknown PowerVR SDK PVRTC exception";
		return 4;
	}
}

} // extern "C"
