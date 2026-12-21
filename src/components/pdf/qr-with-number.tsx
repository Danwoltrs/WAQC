import React from 'react'
import { Image, Text, View } from '@react-pdf/renderer'

/**
 * The QR with a number in a white box at its centre. The box covers about 7%
 * of the code, well inside what H error correction (30%) restores, and clear
 * of the three finder squares in the corners. Three-digit numbers get a
 * smaller type so they still fit the box.
 */
export function QrWithNumber({
  src,
  position,
  size,
  ink = '#000000',
}: {
  src: string
  position: number
  size: number
  ink?: string
}) {
  const box = Math.round(size * 0.26)
  return (
    <View style={{ width: size, height: size, backgroundColor: '#ffffff' }}>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf images take no alt */}
      <Image src={src} style={{ width: size, height: size }} />
      <View
        style={{
          position: 'absolute',
          left: (size - box) / 2,
          top: (size - box) / 2,
          width: box,
          height: box,
          backgroundColor: '#ffffff',
          borderRadius: box * 0.18,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text
          style={{
            fontSize: box * (position > 99 ? 0.44 : position > 9 ? 0.56 : 0.7),
            fontFamily: 'Times-Bold',
            color: ink,
            lineHeight: 1,
          }}
        >
          {position}
        </Text>
      </View>
    </View>
  )
}
